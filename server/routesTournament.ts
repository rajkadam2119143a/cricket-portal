import { z } from "zod";
import { DEFAULT_GOVERNANCE, evaluateVotes, validateGovernance, type Governance } from "../src/lib/engine/committee";
import { hasErrors, professionalUnderarmBaseline, RulesetSchema, validateRuleset } from "../src/lib/engine/rules";
import type { Fixture, MatchDoc, Player, RuleProposal, Team, Tournament } from "../src/lib/domain";
import { loadUsers } from "./auth";
import { clean, bad, conflict, forbidden, notFound, readBody, rid, route, zId, zIso, zName, zText, zUrl, ApiError, json } from "./http";
import { assertWritableTournament, parseRosterCsv, rosterToCsv, slugify } from "./util";
import { audit, activeRulebook, makeMatchId, nowIso, readFixtures, readIndex, readTeams, readTournament, syncIndex, tp, updateFixtures, updateTeams, updateTournament } from "./repo";
import { requireManage, requireUser, committeeMember, canManageTournament } from "./perm";
import { exists, writeJson, deleteKeys } from "./storage";
import { listCases, recomputeTournament } from "./competition";
import { evaluateRulePublishReadiness, expiryFor } from "./lifecycle";

/* ---------------- shared input schemas ---------------- */
const GovernanceSchema = z.object({
  members: z.array(z.object({ userId: zId, name: zName(), role: z.enum(["chair", "voting", "observer"]) })).max(25),
  quorum: z.number().int().min(1).max(25),
  threshold: z.enum(["majority", "two_thirds", "unanimous"]),
  chairCastingVote: z.boolean(),
  allowAbstain: z.boolean(),
  recuseInvolved: z.boolean(),
});

const DetailsSchema = z.object({
  name: zName(100),
  season: zName(40),
  description: zText(2000).default(""),
  visibility: z.enum(["public", "private"]).default("public"),
  startDate: zIso,
  endDate: zIso,
  venues: z.array(zName(80)).max(20).default([]),
  location: zText(120).default(""),
  timezone: z.string().max(60).default("Asia/Kolkata"),
  logoUrl: zUrl,
  bannerUrl: zUrl,
});

const TimezoneOk = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

async function uniqueSlug(base: string): Promise<string> {
  const idx = await readIndex();
  let s = base || "tournament";
  let n = 2;
  while (idx.some((e) => e.slug === s)) s = `${base}-${n++}`;
  return s;
}

const strip = (t: Tournament) => t; // organizer-facing view keeps everything; public views use sanitizers in routesPublic

export const tournamentRoutes = [
  /* ---- list / create ---- */
  route("GET", "/tournaments", async ({ user }) => {
    const u = requireUser(user);
    const idx = await readIndex();
    const mine: typeof idx = [];
    for (const e of idx) {
      if (e.status === "deleted" && u.role !== "admin" && e.organizerId !== u.id) continue;
      if (u.role === "admin" || e.organizerId === u.id) mine.push(e);
    }
    return { tournaments: mine };
  }),

  route("POST", "/tournaments", async ({ req, user }) => {
    const u = requireUser(user);
    if (!["admin", "organizer"].includes(u.role)) throw forbidden("Only organizers can create tournaments.");
    const d = await readBody(req, DetailsSchema);
    if (!TimezoneOk(d.timezone)) throw bad("BAD_TIMEZONE", "Unknown timezone.");
    if (Date.parse(d.endDate) < Date.parse(d.startDate)) throw bad("BAD_DATES", "The end date cannot be before the start date.");
    const id = rid(10);
    const t: Tournament = {
      schemaVersion: 1,
      version: 0,
      id,
      slug: await uniqueSlug(slugify(`${d.name} ${d.season}`)),
      ...d,
      organizerId: u.id,
      organizerName: u.name,
      coOrganizerIds: [],
      status: "draft",
      setupStep: 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      rulebook: { draft: professionalUnderarmBaseline(), versions: [], proposals: [] },
      committee: { ...DEFAULT_GOVERNANCE, members: [{ userId: u.id, name: u.name, role: "chair" }] },
      retention: { policy: "1y", recoveryDays: 30 },
    };
    await writeJson(tp(id, "tournament.json"), t, { createOnly: true });
    await syncIndex(t);
    await audit(id, u, "tournament.create", id);
    return { tournament: t };
  }),

  route("GET", "/tournaments/:id", async ({ params, user }) => {
    const u = requireUser(user);
    const t = (await readTournament(params.id)).data;
    if (!canManageTournament(u, t) && !committeeMember(u, t)) throw forbidden("Only the organizer and the rules committee can open the tournament manager.");
    const [teams, fixtures] = await Promise.all([readTeams(t.id), readFixtures(t.id)]);
    const canSeePrivate = canManageTournament(u, t);
    const teamsOut = canSeePrivate ? teams.data.teams : teams.data.teams.map(stripPrivate);
    return { tournament: strip(t), teams: teamsOut, teamsVersion: teams.data.version, fixtures: fixtures.data.fixtures, fixturesVersion: fixtures.data.version, canManage: canSeePrivate, activeVersion: activeRulebook(t)?.version ?? null };
  }),

  route("PATCH", "/tournaments/:id", async ({ req, params, user }) => {
    const t0 = (await readTournament(params.id)).data;
    const u = requireManage(user, t0);
    assertWritableTournament(t0);
    const body = await readBody(
      req,
      z.object({
        details: DetailsSchema.partial().optional(),
        committee: GovernanceSchema.optional(),
        retention: z.object({ policy: z.enum(["90d", "1y", "3y", "indefinite"]), recoveryDays: z.number().int().min(1).max(365) }).optional(),
        setupStep: z.number().int().min(1).max(7).optional(),
        coOrganizerIds: z.array(zId).max(5).optional(),
      }),
    );
    if (body.committee) {
      if (t0.status !== "draft") throw conflict("GOVERNANCE_LOCKED", "Committee governance is set before publication and is shown publicly; it cannot be changed afterwards.");
      const issues = validateGovernance(body.committee);
      if (issues.length) throw new ApiError(422, "GOVERNANCE_INVALID", issues[0], { issues });
    }
    if (body.details?.timezone && !TimezoneOk(body.details.timezone)) throw bad("BAD_TIMEZONE", "Unknown timezone.");
    const out = await updateTournament(t0.id, (t) => {
      if (body.details) Object.assign(t, body.details);
      if (Date.parse(t.endDate) < Date.parse(t.startDate)) throw bad("BAD_DATES", "The end date cannot be before the start date.");
      if (body.committee) t.committee = body.committee as Governance;
      if (body.retention) {
        t.retention.policy = body.retention.policy;
        t.retention.recoveryDays = body.retention.recoveryDays;
        if (t.status === "archived") t.retention.expiresAt = expiryFor(t.retention.policy, t.retention.archivedAt ?? nowIso());
      }
      if (body.setupStep) t.setupStep = Math.max(t.setupStep, body.setupStep);
      if (body.coOrganizerIds) t.coOrganizerIds = body.coOrganizerIds;
    });
    await audit(t0.id, u, "tournament.update", t0.id, undefined, { fields: Object.keys(body) });
    return { tournament: out };
  }),

  /* ---- rulebook ---- */
  route("POST", "/tournaments/:id/rules/validate", async ({ req, params, user }) => {
    const t = (await readTournament(params.id)).data;
    requireManage(user, t);
    const { ruleset } = await readBody(req, z.object({ ruleset: z.unknown() }));
    const parsed = RulesetSchema.parse(ruleset);
    return { ruleset: parsed, issues: validateRuleset(parsed) };
  }),

  route("PUT", "/tournaments/:id/rules/draft", async ({ req, params, user }) => {
    const t0 = (await readTournament(params.id)).data;
    const u = requireManage(user, t0);
    assertWritableTournament(t0);
    const { ruleset } = await readBody(req, z.object({ ruleset: z.unknown() }));
    const parsed = RulesetSchema.parse(ruleset);
    await updateTournament(t0.id, (t) => {
      t.rulebook.draft = parsed;
    });
    await audit(t0.id, u, "rules.draft.save", t0.id);
    return { ruleset: parsed, issues: validateRuleset(parsed) };
  }),

  route("POST", "/tournaments/:id/rules/proposals", async ({ req, params, user }) => {
    const t0 = (await readTournament(params.id)).data;
    const u = requireManage(user, t0);
    assertWritableTournament(t0);
    const body = await readBody(req, z.object({ reason: zText(600).default(""), scope: zText(200).default("Whole tournament"), effectiveFrom: zIso.optional() }));
    const draft = RulesetSchema.parse(t0.rulebook.draft);
    const issues = validateRuleset(draft);
    if (hasErrors(issues)) throw new ApiError(422, "RULES_INVALID", "Fix the rule conflicts before sending the rulebook for approval.", { issues });
    const govIssues = validateGovernance(t0.committee);
    if (govIssues.length) throw new ApiError(422, "GOVERNANCE_INVALID", govIssues[0], { issues: govIssues });
    if (t0.rulebook.proposals.some((p) => p.status === "pending")) throw conflict("PROPOSAL_PENDING", "A rulebook proposal is already waiting for committee votes.");
    const isAmend = t0.rulebook.versions.length > 0;
    const started = !!t0.startedAt;
    if (isAmend && !body.reason) throw bad("REASON_REQUIRED", "An amendment needs a reason.");
    if (started) {
      const cur = activeRulebook(t0, new Date(8.64e15))?.ruleset;
      if (cur && (JSON.stringify(cur.potm) !== JSON.stringify(draft.potm) || JSON.stringify(cur.nrr) !== JSON.stringify(draft.nrr)))
        throw conflict("RULE_LOCKED", "The Player of the Match formula and the NRR method are locked once the first match has begun.");
      if (!body.effectiveFrom) throw bad("EFFECTIVE_REQUIRED", "Choose when this amendment takes effect. Completed matches are never recalculated.");
    }
    const p: RuleProposal = {
      id: rid(8),
      kind: isAmend ? "amendment" : "initial",
      ruleset: draft,
      reason: body.reason || "Initial rulebook",
      scope: body.scope,
      effectiveFrom: body.effectiveFrom ?? nowIso(),
      baseVersion: t0.rulebook.versions.length ? Math.max(...t0.rulebook.versions.map((v) => v.version)) : null,
      proposedBy: u.id,
      proposedByName: u.name,
      proposedAt: nowIso(),
      votes: [],
      status: "pending",
    };
    if (p.effectiveFrom && Date.parse(p.effectiveFrom) < Date.now() - 60_000 && started) throw bad("EFFECTIVE_PAST", "An amendment cannot take effect in the past.");
    await updateTournament(t0.id, (t) => {
      t.rulebook.proposals.push(p);
    });
    await audit(t0.id, u, "rules.propose", p.id, p.reason);
    return { proposal: p };
  }),

  route("POST", "/tournaments/:id/rules/proposals/:pid/votes", async ({ req, params, user }) => {
    const t0 = (await readTournament(params.id)).data;
    const u = requireUser(user);
    const member = committeeMember(u, t0);
    if (!member || member.role === "observer") throw forbidden("Only voting committee members can vote on the rulebook.");
    const body = await readBody(req, z.object({ vote: z.enum(["approve", "reject", "abstain"]), note: zText(500).optional() }));
    if (body.vote === "abstain" && !t0.committee.allowAbstain) throw bad("NO_ABSTAIN", "This committee does not allow abstaining.");
    let approved: RuleProposal | null = null;
    const out = await updateTournament(t0.id, (t) => {
      const p = t.rulebook.proposals.find((x) => x.id === params.pid);
      if (!p) throw notFound("That proposal");
      if (p.status !== "pending") throw conflict("PROPOSAL_CLOSED", `This proposal is already ${p.status}.`);
      p.votes.push({ memberId: u.id, memberName: u.name, vote: body.vote, note: body.note, at: nowIso() });
      const ev = evaluateVotes(t.committee, p.votes);
      if (ev.status !== "pending") {
        p.status = ev.status;
        p.decidedAt = nowIso();
        p.decisionReason = ev.reason;
        if (ev.status === "approved") {
          const version = (t.rulebook.versions.length ? Math.max(...t.rulebook.versions.map((v) => v.version)) : 0) + 1;
          t.rulebook.versions.push({ version, ruleset: p.ruleset, approvedAt: p.decidedAt, proposalId: p.id, reason: p.reason, scope: p.scope, effectiveFrom: p.effectiveFrom });
          approved = p;
        }
      }
    });
    await audit(t0.id, u, "rules.vote", params.pid, body.note, { vote: body.vote });
    if (approved) await audit(t0.id, { id: "system", name: "System" }, "rules.approved", params.pid, (approved as RuleProposal).decisionReason);
    return { proposal: out.rulebook.proposals.find((p) => p.id === params.pid), versions: out.rulebook.versions };
  }),

  route("POST", "/tournaments/:id/rules/proposals/:pid/withdraw", async ({ params, user }) => {
    const t0 = (await readTournament(params.id)).data;
    const u = requireManage(user, t0);
    await updateTournament(t0.id, (t) => {
      const p = t.rulebook.proposals.find((x) => x.id === params.pid);
      if (!p || p.status !== "pending") throw conflict("PROPOSAL_CLOSED", "Only a pending proposal can be withdrawn.");
      p.status = "withdrawn";
      p.decidedAt = nowIso();
    });
    await audit(t0.id, u, "rules.withdraw", params.pid);
    return { ok: true };
  }),

  /* ---- teams & players ---- */
  route("PUT", "/tournaments/:id/teams", async ({ req, params, user }) => {
    const t = (await readTournament(params.id)).data;
    const u = requireManage(user, t);
    assertWritableTournament(t);
    const body = await readBody(req, z.object({ teams: z.array(TeamSchema).max(40), expectedVersion: z.number().int().optional() }));
    const fx = (await readFixtures(t.id)).data.fixtures;
    const rules = activeRulebook(t)?.ruleset ?? RulesetSchema.parse(t.rulebook.draft);
    const problems = validateTeams(body.teams as Team[], rules.squadMax);
    if (problems.length) throw new ApiError(422, "ROSTER_INVALID", problems[0], { issues: problems });
    const out = await updateTeams(t.id, (d) => {
      if (body.expectedVersion !== undefined && d.version !== body.expectedVersion) throw conflict("STALE_VERSION", "Teams were changed by someone else. Reload and try again.", { currentVersion: d.version });
      const next = (body.teams as Team[]).map((x) => ({ ...x, id: x.id || rid(8), players: x.players.map((p) => ({ ...p, id: p.id || rid(8) })) }));
      for (const old of d.teams) if (!next.some((n) => n.id === old.id) && fx.some((f) => f.teamAId === old.id || f.teamBId === old.id)) throw conflict("TEAM_HAS_FIXTURES", `${old.name} has fixtures. Mark it as withdrawn instead of deleting it.`);
      d.teams = next;
    });
    await audit(t.id, u, "teams.save", t.id, undefined, { teams: out.teams.length });
    return { teams: out.teams, version: out.version };
  }),

  route("POST", "/tournaments/:id/teams/import", async ({ req, params, user }) => {
    const t = (await readTournament(params.id)).data;
    const u = requireManage(user, t);
    assertWritableTournament(t);
    const body = await readBody(req, z.object({ teamId: zId, csv: z.string().max(200_000), dryRun: z.boolean().default(true), skipInvalid: z.boolean().default(false) }));
    const { data: td } = await readTeams(t.id);
    const team = td.teams.find((x) => x.id === body.teamId);
    if (!team) throw notFound("That team");
    const parsed = parseRosterCsv(body.csv);
    const rules = activeRulebook(t)?.ruleset ?? RulesetSchema.parse(t.rulebook.draft);
    const existing = new Set(team.players.map((p) => (p.externalId ? `id:${p.externalId.toLowerCase()}` : `n:${p.fullName.toLowerCase()}`)));
    const errors = [...parsed.errors];
    const good: Player[] = [];
    for (const r of parsed.rows) {
      const k = r.externalId ? `id:${r.externalId.toLowerCase()}` : `n:${r.fullName.toLowerCase()}`;
      if (existing.has(k)) errors.push({ row: r.row, message: `${r.fullName} is already on this roster.` });
      else {
        existing.add(k);
        good.push({ id: rid(8), fullName: r.fullName, displayName: r.displayName || r.fullName, jersey: r.jersey, battingStyle: r.battingStyle, bowlingStyle: r.bowlingStyle, externalId: r.externalId, rosterStatus: "active" });
      }
    }
    if (team.players.length + good.length > rules.squadMax) errors.push({ row: 0, message: `Importing would exceed the squad limit of ${rules.squadMax}.` });
    const blocked = errors.length > 0 && !body.skipInvalid;
    if (!body.dryRun && !blocked) {
      await updateTeams(t.id, (d) => {
        d.teams.find((x) => x.id === body.teamId)!.players.push(...good);
      });
      await audit(t.id, u, "roster.import", body.teamId, undefined, { imported: good.length, skipped: errors.length });
    }
    return { imported: !body.dryRun && !blocked ? good.length : 0, valid: good.length, errors, applied: !body.dryRun && !blocked };
  }),

  route("GET", "/tournaments/:id/teams/:teamId/roster.csv", async ({ params, user }) => {
    const t = (await readTournament(params.id)).data;
    requireManage(user, t);
    const { data: td } = await readTeams(t.id);
    const team = td.teams.find((x) => x.id === params.teamId);
    if (!team) throw notFound("That team");
    return new Response(rosterToCsv(team.players), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${slugify(team.name)}-roster.csv"`, "Cache-Control": "no-store" } });
  }),

  /* ---- fixtures ---- */
  route("POST", "/tournaments/:id/fixtures", async ({ req, params, user }) => {
    const t = (await readTournament(params.id)).data;
    const u = requireManage(user, t);
    assertWritableTournament(t);
    const body = await readBody(req, z.object({ fixtures: z.array(FixtureInput).min(1).max(200) }));
    const created = await createFixtures(t, body.fixtures);
    await audit(t.id, u, "fixtures.create", t.id, undefined, { count: created.length });
    return { fixtures: created };
  }),

  route("POST", "/tournaments/:id/fixtures/generate", async ({ req, params, user }) => {
    const t = (await readTournament(params.id)).data;
    const u = requireManage(user, t);
    assertWritableTournament(t);
    const body = await readBody(
      req,
      z.object({ startAt: zIso, intervalMinutes: z.number().int().min(15).max(24 * 60).default(120), venue: zText(80).default(""), doubleRound: z.boolean().default(false), matchesPerDay: z.number().int().min(1).max(12).default(2), stage: z.enum(["league", "group"]).default("league") }),
    );
    const { data: td } = await readTeams(t.id);
    const ids = td.teams.filter((x) => x.status === "active").map((x) => x.id);
    if (ids.length < 2) throw bad("NEED_TEAMS", "Add at least two active teams first.");
    const pairs = roundRobin(ids, body.doubleRound);
    const rules = activeRulebook(t)?.ruleset ?? RulesetSchema.parse(t.rulebook.draft);
    let at = Date.parse(body.startAt);
    const list = pairs.map((p, i) => {
      if (i > 0 && i % body.matchesPerDay === 0) at += 24 * 3600_000 - (body.matchesPerDay - 1) * body.intervalMinutes * 60_000;
      else if (i > 0) at += body.intervalMinutes * 60_000;
      return { teamAId: p.a, teamBId: p.b, scheduledAt: new Date(at).toISOString(), venue: body.venue || t.venues[0] || "", stage: body.stage, round: `Round ${p.round}`, overs: rules.oversPerInnings } as z.infer<typeof FixtureInput>;
    });
    const created = await createFixtures(t, list);
    await audit(t.id, u, "fixtures.generate", t.id, undefined, { count: created.length });
    return { fixtures: created };
  }),

  route("PATCH", "/tournaments/:id/fixtures/:fid", async ({ req, params, user }) => {
    const t = (await readTournament(params.id)).data;
    const u = requireManage(user, t);
    assertWritableTournament(t);
    const body = await readBody(
      req,
      z.object({ scheduledAt: zIso.optional(), venue: zText(80).optional(), scorekeeperId: zId.nullish(), round: zText(40).optional(), group: zText(20).optional(), overs: z.number().int().min(1).max(50).optional(), status: z.enum(["scheduled", "postponed", "cancelled"]).optional(), stage: z.enum(["league", "group", "quarter_final", "semi_final", "third_place", "final"]).optional() }),
    );
    const mid = makeMatchId(t.id, params.fid);
    const { readMatch, updateMatch } = await import("./repo");
    const { data: m0 } = await readMatch(mid);
    if (["live", "innings_break", "completed", "result_pending", "abandoned"].includes(m0.status) && (body.overs || body.status || body.stage))
      throw conflict("MATCH_STARTED", "This match has already started, so its format and status cannot be changed.");
    let sk: { id: string; name: string } | null | undefined;
    if (body.scorekeeperId !== undefined) sk = body.scorekeeperId ? await findScorekeeper(body.scorekeeperId) : null;
    const m = await updateMatch(mid, (x) => {
      if (body.scheduledAt) x.scheduledAt = body.scheduledAt;
      if (body.venue !== undefined) x.venue = body.venue;
      if (body.overs) x.overs = body.overs;
      if (body.stage) x.stage = body.stage;
      if (body.group !== undefined) x.group = body.group;
      if (sk !== undefined) x.scorekeeperId = sk?.id;
      if (body.status) x.status = body.status;
    });
    const fx = await updateFixtures(t.id, (d) => {
      const f = d.fixtures.find((y) => y.id === params.fid);
      if (!f) throw notFound("That fixture");
      Object.assign(f, { scheduledAt: m.scheduledAt, venue: m.venue, overs: m.overs, stage: m.stage, group: m.group, status: m.status });
      if (body.round !== undefined) f.round = body.round;
      if (sk !== undefined) {
        f.scorekeeperId = sk?.id;
        f.scorekeeperName = sk?.name;
      }
    });
    await audit(t.id, u, "fixture.update", params.fid, undefined, body as Record<string, unknown>);
    return { fixture: fx.fixtures.find((f) => f.id === params.fid) };
  }),

  route("DELETE", "/tournaments/:id/fixtures/:fid", async ({ params, user }) => {
    const t = (await readTournament(params.id)).data;
    const u = requireManage(user, t);
    assertWritableTournament(t);
    const mid = makeMatchId(t.id, params.fid);
    const { readMatch } = await import("./repo");
    const { data: m } = await readMatch(mid);
    if (m.status !== "scheduled" && m.status !== "postponed" && m.status !== "cancelled") throw conflict("MATCH_STARTED", "Only a fixture that has not started can be deleted. Cancel it instead.");
    if (await exists(tp(t.id, `matches/${mid}/snapshot.json`))) throw conflict("MATCH_STARTED", "This match already has scoring data. Cancel it instead.");
    await updateFixtures(t.id, (d) => {
      d.fixtures = d.fixtures.filter((f) => f.id !== params.fid);
    });
    await deleteKeys([tp(t.id, `matches/${mid}/match.json`)]);
    await audit(t.id, u, "fixture.delete", params.fid);
    return { ok: true };
  }),

  route("GET", "/tournaments/:id/cases", async ({ params, user }) => {
    const t = (await readTournament(params.id)).data;
    const u = requireUser(user);
    if (!canManageTournament(u, t) && !committeeMember(u, t)) throw forbidden("Case votes and evidence are visible to the organizer and the committee only.");
    return { cases: await listCases(t.id) };
  }),

  route("POST", "/tournaments/:id/recalculate", async ({ params, user }) => {
    const t = (await readTournament(params.id)).data;
    const u = requireManage(user, t);
    const derived = await recomputeTournament(t.id);
    await audit(t.id, u, "standings.recalculate", t.id);
    return { derived };
  }),

  route("GET", "/tournaments/:id/audit", async ({ params, user }) => {
    const t = (await readTournament(params.id)).data;
    requireManage(user, t);
    const { listKeys, readJson } = await import("./storage");
    const keys = (await listKeys(tp(t.id, "audit/"))).sort().reverse().slice(0, 14);
    const docs = await Promise.all(keys.map((k) => readJson<{ entries: unknown[] }>(k)));
    return { entries: docs.flatMap((d) => d?.data.entries ?? []).reverse().slice(0, 300) };
  }),

  route("GET", "/tournaments/:id/readiness", async ({ params, user }) => {
    const t = (await readTournament(params.id)).data;
    requireManage(user, t);
    return evaluateRulePublishReadiness(t);
  }),
];

/* ---------------- helpers ---------------- */
const TeamSchema = z.object({
  id: z.string().max(64).default(""),
  name: zName(60),
  shortCode: z.string().transform((s) => clean(s).toUpperCase()).pipe(z.string().min(2).max(5)),
  color: z.string().max(20).optional(),
  badgeUrl: zUrl,
  captainUserId: zId.optional(),
  captainPlayerId: z.string().max(64).optional(),
  status: z.enum(["active", "withdrawn"]).default("active"),
  contact: z.object({ name: zText(80).optional(), email: z.string().max(120).optional(), phone: z.string().max(30).optional() }).optional(),
  players: z
    .array(
      z.object({
        id: z.string().max(64).default(""),
        fullName: zName(80),
        displayName: zText(40).default(""),
        jersey: z.number().int().min(0).max(999).nullish(),
        battingStyle: zText(40).optional(),
        bowlingStyle: zText(40).optional(),
        photoUrl: zUrl,
        rosterStatus: z.enum(["active", "inactive"]).default("active"),
        externalId: zText(40).optional(),
        contact: z.object({ email: z.string().max(120).optional(), phone: z.string().max(30).optional() }).optional(),
      }),
    )
    .max(40),
});

export function validateTeams(teams: Team[], squadMax: number): string[] {
  const out: string[] = [];
  const names = new Set<string>();
  const codes = new Set<string>();
  for (const t of teams) {
    const n = t.name.toLowerCase();
    if (names.has(n)) out.push(`Team name "${t.name}" is used twice. Team names must be unique in a tournament.`);
    names.add(n);
    if (codes.has(t.shortCode)) out.push(`Short code "${t.shortCode}" is used twice.`);
    codes.add(t.shortCode);
    if (t.players.filter((p) => p.rosterStatus === "active").length > squadMax) out.push(`${t.name} has more than ${squadMax} active players (the squad limit).`);
    const seen = new Set<string>();
    const jerseys = new Set<number>();
    for (const p of t.players) {
      const key = p.externalId ? `id:${p.externalId.toLowerCase()}` : `n:${p.fullName.toLowerCase()}`;
      if (seen.has(key)) out.push(`${t.name}: ${p.fullName} appears twice on the roster.`);
      seen.add(key);
      if (p.jersey !== null && p.jersey !== undefined) {
        if (jerseys.has(p.jersey)) out.push(`${t.name}: jersey number ${p.jersey} is used twice.`);
        jerseys.add(p.jersey);
      }
    }
  }
  return out;
}

export function stripPrivate(t: Team): Team {
  const { contact: _c, ...rest } = t;
  return { ...rest, players: t.players.map(({ contact: _pc, ...p }) => p) };
}

const FixtureInput = z.object({
  teamAId: zId,
  teamBId: zId,
  scheduledAt: zIso,
  venue: zText(80).default(""),
  stage: z.enum(["league", "group", "quarter_final", "semi_final", "third_place", "final"]).default("league"),
  group: zText(20).optional(),
  round: zText(40).optional(),
  overs: z.number().int().min(1).max(50).optional(),
  scorekeeperId: zId.optional(),
});

async function findScorekeeper(id: string): Promise<{ id: string; name: string }> {
  const u = (await loadUsers()).find((x) => x.id === id && !x.disabled);
  if (!u || !["scorekeeper", "organizer", "admin"].includes(u.role)) throw bad("BAD_SCOREKEEPER", "Choose a user with the scorekeeper role.");
  return { id: u.id, name: u.name };
}

async function createFixtures(t: Tournament, items: z.infer<typeof FixtureInput>[]): Promise<Fixture[]> {
  const { data: td } = await readTeams(t.id);
  const rules = activeRulebook(t)?.ruleset ?? RulesetSchema.parse(t.rulebook.draft);
  const created: Fixture[] = [];
  const matches: MatchDoc[] = [];
  for (const it of items) {
    if (it.teamAId === it.teamBId) throw bad("SAME_TEAM", "A team cannot play itself.");
    for (const id of [it.teamAId, it.teamBId]) if (!td.teams.some((x) => x.id === id && x.status === "active")) throw bad("UNKNOWN_TEAM", "A fixture refers to a team that does not exist or has withdrawn.");
    const sk = it.scorekeeperId ? await findScorekeeper(it.scorekeeperId) : null;
    const f: Fixture = { id: rid(8), teamAId: it.teamAId, teamBId: it.teamBId, scheduledAt: it.scheduledAt, venue: it.venue || t.venues[0] || "", stage: it.stage, group: it.group, round: it.round, overs: it.overs ?? rules.oversPerInnings, scorekeeperId: sk?.id, scorekeeperName: sk?.name, status: "scheduled" };
    created.push(f);
    matches.push({
      schemaVersion: 1, version: 0, id: makeMatchId(t.id, f.id), tournamentId: t.id, teamAId: f.teamAId, teamBId: f.teamBId, scheduledAt: f.scheduledAt, venue: f.venue, stage: f.stage, group: f.group, overs: f.overs, scorekeeperId: f.scorekeeperId, status: "scheduled",
      toss: null, xi: {}, officials: {}, rulesVersion: null, rules: null, rosterOverrides: [], calculated: null, official: null, adjustments: [], correctionAuthorized: false, fieldingConfirmed: false, caseIds: [], final: null,
    });
  }
  for (const m of matches) await writeJson(tp(t.id, `matches/${m.id}/match.json`), m, { createOnly: true });
  await updateFixtures(t.id, (d) => {
    d.fixtures.push(...created);
  });
  return created;
}

export function roundRobin(ids: string[], double: boolean): { a: string; b: string; round: number }[] {
  const teams = [...ids];
  if (teams.length % 2) teams.push("__bye__");
  const n = teams.length;
  const out: { a: string; b: string; round: number }[] = [];
  for (let r = 0; r < n - 1; r++) {
    for (let i = 0; i < n / 2; i++) {
      const a = teams[i];
      const b = teams[n - 1 - i];
      if (a !== "__bye__" && b !== "__bye__") out.push(r % 2 ? { a: b, b: a, round: r + 1 } : { a, b, round: r + 1 });
    }
    teams.splice(1, 0, teams.pop() as string);
  }
  if (double) out.push(...out.map((m) => ({ a: m.b, b: m.a, round: m.round + n - 1 })));
  return out;
}


export { json };
