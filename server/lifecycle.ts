import { createHash } from "node:crypto";
import { z } from "zod";
import { validateGovernance } from "../src/lib/engine/committee";
import type { Tournament } from "../src/lib/domain";
import { assertReadyToComplete, listCases, recomputeTournament } from "./competition";
import { ApiError, bad, conflict, forbidden, json, notFound, readBody, route, zName } from "./http";
import { requireManage, requireUser } from "./perm";
import { audit, activeRulebook, nowIso, readDerived, readFixtures, readIndex, readMatch, readTeams, readTournament, readTournamentAny, syncIndex, tp, updateTournament } from "./repo";
import { deleteKeys, listKeys, readJson, writeJson } from "./storage";
import { toCsv } from "./util";

export interface Readiness {
  ok: boolean;
  items: { id: string; ok: boolean; blocking: boolean; message: string }[];
}

export async function evaluateRulePublishReadiness(t: Tournament): Promise<Readiness> {
  const [{ data: td }, { data: fx }] = await Promise.all([readTeams(t.id), readFixtures(t.id)]);
  const active = td.teams.filter((x) => x.status === "active");
  const items: Readiness["items"] = [];
  const add = (id: string, ok: boolean, message: string, blocking = true) => items.push({ id, ok, blocking, message });
  add("rulebook", t.rulebook.versions.length > 0, t.rulebook.versions.length ? `Rulebook version ${activeRulebook(t, new Date(8.64e15))?.version} approved by the committee.` : "The committee has not approved a rulebook yet.");
  const gov = validateGovernance(t.committee);
  add("committee", gov.length === 0, gov.length ? gov[0] : "Committee governance is set.");
  add("teams", active.length >= 2, active.length >= 2 ? `${active.length} teams registered.` : "Add at least two teams.");
  const small = active.filter((x) => x.players.filter((p) => p.rosterStatus === "active").length < 2);
  add("rosters", small.length === 0 && active.length > 0, small.length ? `${small.map((s) => s.name).join(", ")} need at least two players.` : "Every team has players.");
  add("fixtures", fx.fixtures.length > 0, fx.fixtures.length ? `${fx.fixtures.length} fixtures scheduled.` : "Create at least one fixture.");
  const noSk = fx.fixtures.filter((f) => !f.scorekeeperId && f.status === "scheduled").length;
  add("scorekeepers", noSk === 0, noSk ? `${noSk} fixture(s) have no scorekeeper yet (you can assign them later).` : "Every fixture has a scorekeeper.", false);
  return { ok: items.every((i) => i.ok || !i.blocking), items };
}

const ConfirmSchema = z.object({ confirm: z.literal(true) });

/* ------------------------------------------------------------------ export ---- */
export async function buildExport(t: Tournament, includePrivate: boolean) {
  const [{ data: td }, { data: fx }, cases, derived] = await Promise.all([readTeams(t.id), readFixtures(t.id), listCases(t.id), readDerived(t.id)]);
  const matches = [];
  for (const f of fx.fixtures) {
    try {
      const mid = `${t.id}_${f.id}`;
      const { data: m } = await readMatch(mid);
      const evKeys = (await listKeys(tp(t.id, `matches/${mid}/events/`))).sort();
      const events = [];
      for (let i = 0; i < evKeys.length; i += 20) events.push(...(await Promise.all(evKeys.slice(i, i + 20).map((k) => readJson(k)))).map((r) => r?.data));
      matches.push({ match: m, events });
    } catch {
      /* fixture without match doc */
    }
  }
  const auditKeys = (await listKeys(tp(t.id, "audit/"))).sort();
  const audit = (await Promise.all(auditKeys.map((k) => readJson<{ entries: unknown[] }>(k)))).flatMap((d) => d?.data.entries ?? []);
  const teams = includePrivate ? td.teams : td.teams.map(({ contact: _c, players, ...r }) => ({ ...r, players: players.map(({ contact: _pc, ...p }) => p) }));
  return { schemaVersion: 1, exportedAt: nowIso(), tournament: t, teams, fixtures: fx.fixtures, matches, cases: includePrivate ? cases : cases.map(({ votes: _v, evidence: _e, ...c }) => c), derived, audit: includePrivate ? audit : [] };
}

async function csvDataset(t: Tournament, dataset: string): Promise<string> {
  const [{ data: td }, { data: fx }, derived] = await Promise.all([readTeams(t.id), readFixtures(t.id), readDerived(t.id)]);
  const team = (id: string) => td.teams.find((x) => x.id === id)?.name ?? id;
  const player = (id: string) => td.teams.flatMap((x) => x.players).find((p) => p.id === id)?.displayName ?? id;
  switch (dataset) {
    case "fixtures":
      return toCsv([["Date", "Venue", "Stage", "Group", "Round", "Team A", "Team B", "Status", "Result"], ...fx.fixtures.map((f) => [f.scheduledAt, f.venue, f.stage, f.group ?? "", f.round ?? "", team(f.teamAId), team(f.teamBId), f.status, f.resultSummary ?? ""])]);
    case "batting":
      return toCsv([["Rank", "Player", "Team", "Matches", "Innings", "Runs", "Balls", "Highest", "Not outs", "Strike rate", "Fours", "Sixes"], ...(derived?.stats.boards.find((b) => b.key === "most_runs")?.rows ?? []).map((r) => [r.rank, player(r.playerId), team(r.teamId), r.values.matches, r.values.innings, r.values.runs, r.values.balls, r.values.highest, r.values.notOuts, r.values.strikeRate, r.values.fours, r.values.sixes])]);
    case "bowling":
      return toCsv([["Rank", "Player", "Team", "Matches", "Legal balls", "Runs", "Wickets", "Maidens", "Economy", "Best"], ...(derived?.stats.boards.find((b) => b.key === "most_wickets")?.rows ?? []).map((r) => [r.rank, player(r.playerId), team(r.teamId), r.values.matches, r.values.legalBalls, r.values.runs, r.values.wickets, r.values.maidens, r.values.economy, r.values.best])]);
    default:
      return toCsv([
        ["Rank", "Team", "Played", "Won", "Lost", "Tied", "No result", "Points", "Runs for", "Balls faced", "Runs against", "Balls bowled", "NRR", "Why this rank"],
        ...(derived?.standings.rows ?? []).map((r) => [r.rank, team(r.teamId), r.played, r.won, r.lost, r.tied, r.noResult, r.points, r.runsFor, r.ballsFaced, r.runsAgainst, r.ballsBowled, r.nrr.toFixed(derived?.standings.decimals ?? 3), r.explanation]),
      ]);
  }
}

export const expiryFor = (policy: Tournament["retention"]["policy"], from: string): string | null => {
  const d = new Date(from);
  if (policy === "90d") d.setDate(d.getDate() + 90);
  else if (policy === "1y") d.setFullYear(d.getFullYear() + 1);
  else if (policy === "3y") d.setFullYear(d.getFullYear() + 3);
  else return null;
  return d.toISOString();
};

/* ------------------------------------------------------------------ routes ---- */
export const lifecycleRoutes = [
  route("POST", "/tournaments/:id/publish", async ({ req, params, user }) => {
    const t = (await readTournament(params.id)).data;
    const u = requireManage(user, t);
    await readBody(req, ConfirmSchema);
    if (t.status !== "draft") throw conflict("NOT_DRAFT", "Only a draft tournament can be published.");
    const r = await evaluateRulePublishReadiness(t);
    if (!r.ok) throw new ApiError(422, "NOT_READY", r.items.find((i) => !i.ok && i.blocking)?.message ?? "Not ready to publish.", { readiness: r });
    const out = await updateTournament(t.id, (x) => {
      x.status = "published";
      x.setupStep = 7;
    });
    await recomputeTournament(t.id);
    await audit(t.id, u, "tournament.publish", t.id);
    return { tournament: out };
  }),

  route("POST", "/tournaments/:id/complete", async ({ req, params, user }) => {
    const t = (await readTournament(params.id)).data;
    const u = requireManage(user, t);
    await readBody(req, ConfirmSchema);
    if (!["published", "in_progress"].includes(t.status)) throw conflict("BAD_STATE", "Only a running tournament can be completed.");
    const problems = await assertReadyToComplete(t);
    if (problems.length) throw new ApiError(422, "NOT_FINISHED", problems[0], { problems });
    const derived = await recomputeTournament(t.id);
    const out = await updateTournament(t.id, (x) => {
      x.status = "completed";
      x.completedAt = nowIso();
    });
    await audit(t.id, u, "tournament.complete", t.id, undefined, { champions: derived.placements.champions });
    return { tournament: out, placements: derived.placements };
  }),

  route("POST", "/tournaments/:id/archive", async ({ req, params, user }) => {
    const t = (await readTournament(params.id)).data;
    const u = requireManage(user, t);
    await readBody(req, ConfirmSchema);
    if (t.status !== "completed") throw conflict("NOT_COMPLETED", "Complete the tournament before archiving it.");
    await recomputeTournament(t.id);
    const bundle = await buildExport(t, true);
    const text = JSON.stringify(bundle);
    const exportId = `archive-${nowIso().replace(/[:.]/g, "-")}`;
    await writeJson(`exports/${t.id}/${exportId}.json`, bundle, { createOnly: true });
    const sha256 = createHash("sha256").update(text).digest("hex");
    const archivedAt = nowIso();
    const out = await updateTournament(t.id, (x) => {
      x.status = "archived";
      x.retention.archivedAt = archivedAt;
      x.retention.expiresAt = expiryFor(x.retention.policy, archivedAt);
    });
    await writeJson(tp(t.id, "archive-manifest.json"), { schemaVersion: 1, exportId, archivedAt, sha256, bytes: text.length, matches: bundle.matches.length, events: bundle.matches.reduce((n, m) => n + m.events.length, 0), retention: out.retention, archivedBy: u.id });
    await audit(t.id, u, "tournament.archive", t.id, undefined, { exportId, sha256 });
    return { tournament: out, exportId };
  }),

  route("POST", "/tournaments/:id/restore", async ({ params, user }) => {
    const r = await readTournamentAny(params.id);
    if (!r) throw notFound("That tournament");
    const t = r.data;
    const u = requireManage(user, t);
    if (t.status === "deleted") {
      if (t.retention.purgeAfter && Date.parse(t.retention.purgeAfter) < Date.now()) throw conflict("PURGE_DUE", "The recovery window has ended.");
      const out = await updateTournament(t.id, (x) => {
        x.status = (x as Tournament & { deletedFrom?: Tournament["status"] }).deletedFrom ?? "archived";
        x.retention.deletedAt = undefined;
        x.retention.purgeAfter = undefined;
      });
      await audit(t.id, u, "tournament.restore", t.id, "restored from deletion");
      return { tournament: out };
    }
    if (t.status === "archived") {
      const out = await updateTournament(t.id, (x) => {
        x.status = "completed";
        x.retention.archivedAt = undefined;
        x.retention.expiresAt = null;
      });
      await audit(t.id, u, "tournament.restore", t.id, "reopened from archive");
      return { tournament: out };
    }
    throw conflict("NOT_ARCHIVED", "Only an archived or deleted tournament can be restored.");
  }),

  route("DELETE", "/tournaments/:id", async ({ req, params, user }) => {
    const t = (await readTournament(params.id)).data;
    const u = requireManage(user, t);
    const body = await readBody(req, z.object({ confirmName: zName(100), reason: z.string().max(300).default("") }));
    if (body.confirmName.toLowerCase() !== t.name.toLowerCase()) throw bad("CONFIRM_NAME", "Type the tournament name exactly to confirm deletion.");
    const out = await updateTournament(t.id, (x) => {
      (x as Tournament & { deletedFrom?: string }).deletedFrom = x.status;
      x.status = "deleted";
      x.retention.deletedAt = nowIso();
      x.retention.purgeAfter = new Date(Date.now() + x.retention.recoveryDays * 86400_000).toISOString();
    });
    await audit(t.id, u, "tournament.delete", t.id, body.reason || "soft-deleted");
    return { tournament: out };
  }),

  route("GET", "/tournaments/:id/export", async ({ params, url, user }) => {
    const t = (await readTournamentAny(params.id))?.data;
    if (!t || t.status === "deleted") throw notFound("That tournament");
    const u = requireManage(user, t);
    const format = url.searchParams.get("format") ?? "json";
    const safe = t.slug.replace(/[^a-z0-9-]/g, "");
    await audit(t.id, u, "tournament.export", t.id, undefined, { format });
    if (format === "csv") {
      const ds = url.searchParams.get("dataset") ?? "standings";
      return new Response(await csvDataset(t, ds), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${safe}-${ds}.csv"`, "Cache-Control": "no-store" } });
    }
    return new Response(JSON.stringify(await buildExport(t, true), null, 1), { headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="${safe}.json"`, "Cache-Control": "no-store" } });
  }),

  /** Organizer can see how long the data is kept and extend it. */
  route("POST", "/tournaments/:id/retention", async ({ req, params, user }) => {
    const t = (await readTournament(params.id)).data;
    const u = requireManage(user, t);
    const body = await readBody(req, z.object({ policy: z.enum(["90d", "1y", "3y", "indefinite"]), recoveryDays: z.number().int().min(1).max(365).optional() }));
    const out = await updateTournament(t.id, (x) => {
      x.retention.policy = body.policy;
      if (body.recoveryDays) x.retention.recoveryDays = body.recoveryDays;
      if (x.status === "archived") {
        // Extending counts from now; shortening is measured from the archive date.
        const fromNow = expiryFor(body.policy, nowIso());
        const fromArchive = expiryFor(body.policy, x.retention.archivedAt ?? nowIso());
        x.retention.expiresAt = fromNow && fromArchive ? (fromNow > fromArchive ? fromNow : fromArchive) : null;
        x.retention.notifiedAt = undefined;
      }
    });
    await audit(t.id, u, "retention.update", t.id, undefined, { policy: body.policy });
    return { tournament: out };
  }),

  /** Scheduled sweep (see vercel.json): soft-delete expired archives, purge after the recovery window. */
  route(
    "GET",
    "/cron/retention",
    async ({ req }) => {
      const secret = process.env.CRON_SECRET;
      if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) throw forbidden("Cron secret required.");
      const idx = await readIndex();
      const summary = { softDeleted: [] as string[], purged: [] as string[], expiringSoon: [] as string[] };
      for (const e of idx) {
        const r = await readTournamentAny(e.id);
        if (!r) continue;
        const t = r.data;
        const now = Date.now();
        if (t.status === "archived" && t.retention.expiresAt) {
          const exp = Date.parse(t.retention.expiresAt);
          if (exp < now) {
            await updateTournament(t.id, (x) => {
              (x as Tournament & { deletedFrom?: string }).deletedFrom = "archived";
              x.status = "deleted";
              x.retention.deletedAt = nowIso();
              x.retention.purgeAfter = new Date(now + x.retention.recoveryDays * 86400_000).toISOString();
            });
            await audit(t.id, { id: "system", name: "Retention job" }, "tournament.expire", t.id, "retention period ended; soft-deleted");
            summary.softDeleted.push(t.id);
          } else if (exp - now < 14 * 86400_000 && !t.retention.notifiedAt) {
            await updateTournament(t.id, (x) => {
              x.retention.notifiedAt = nowIso();
            });
            summary.expiringSoon.push(t.id);
          }
        } else if (t.status === "deleted" && t.retention.purgeAfter && Date.parse(t.retention.purgeAfter) < now) {
          await deleteKeys(await listKeys(tp(t.id, "")));
          await deleteKeys(await listKeys(`exports/${t.id}/`));
          await writeJson(`index/purged/${t.id}.json`, { id: t.id, purgedAt: nowIso(), note: "Deleted after retention and recovery window. No personal data retained." }, {}).catch(() => undefined);
          const { updateJson } = await import("./storage");
          await updateJson<{ version: number; tournaments: { id: string }[] }>("index/tournaments.json", (d) => {
            d.tournaments = d.tournaments.filter((x) => x.id !== t.id);
          });
          summary.purged.push(t.id);
        }
      }
      return summary;
    },
    { public: true },
  ),
];

export { json, requireUser, syncIndex };
