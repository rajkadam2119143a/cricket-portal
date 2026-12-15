import { z } from "zod";
import { matchProgress, replay, effectiveEvents, applyEvent, emptyMatchState, RuleError } from "../src/lib/engine/scoring";
import type { DeliveryInput, MatchContext, ScoringEvent } from "../src/lib/engine/types";
import { buildLiveView } from "../src/lib/engine/view";
import type { FixtureStatus, MatchDoc, Snapshot, Team, Tournament } from "../src/lib/domain";
import { resolveOfficialResult } from "../src/lib/engine/committee";
import { recomputeTournament, refreshOfficialResult, syncFixture, listCases, approvedEffects } from "./competition";
import { ApiError, bad, conflict, forbidden, rid, zIso, zText } from "./http";
import type { SessionUser } from "./auth";
import { audit, activeRulebook, buildCtx, eventPath, matchPath, nowIso, readMatch, readSnapshot, readTeams, readTournament, updateMatch, updateTournament, writeSnapshot } from "./repo";
import { ConflictError, listKeys, readJson, writeJson } from "./storage";
import { canManageTournament, isScorekeeperOf } from "./perm";

/* ------------------------------------------------------------------ *
 * Event-first scoring. One writer per match; the event log is the source of truth.
 *
 * Write order for one scoring action:
 *   1. event object   (create-only, immutable)         <- the "commit point"
 *   2. snapshot.json  (conditional on its ETag)
 *   3. match.json / fixtures list, only if the match status changed
 * If the function dies after (1), the next request notices events/{version+1} exists
 * without the snapshot having caught up, and heals the snapshot before doing anything else.
 * Readers only ever see the last fully written snapshot.
 * ------------------------------------------------------------------ */

const DeliverySchema = z.object({
  bowlerId: z.string().max(64).optional(),
  batterRuns: z.number().int().min(0).max(6),
  boundary: z.boolean().default(false),
  extra: z.enum(["wide", "no_ball", "bye", "leg_bye"]).nullable().default(null),
  extraRuns: z.number().int().min(0).max(8).default(0),
  noBallExtraKind: z.enum(["bye", "leg_bye"]).optional(),
  wicket: z
    .object({
      type: z.enum(["bowled", "caught", "run_out", "stumped", "hit_wicket", "retired_hurt", "retired_out", "obstructing_field", "other"]),
      dismissedBatterId: z.string().max(64),
      incomingBatterId: z.string().max(64).optional(),
      fielderId: z.string().max(64).optional(),
    })
    .optional(),
  notes: zText(200).optional(),
});

export const EventInputSchema = z.discriminatedUnion("eventType", [
  z.object({ eventType: z.literal("innings_start"), strikerId: z.string().max(64), nonStrikerId: z.string().max(64), bowlerId: z.string().max(64) }),
  z.object({ eventType: z.literal("delivery"), delivery: DeliverySchema }),
  z.object({ eventType: z.literal("penalty"), runs: z.number().int().min(1).max(10), reason: zText(200) }),
  z.object({ eventType: z.literal("retire"), batterId: z.string().max(64), kind: z.enum(["hurt", "out"]), incomingBatterId: z.string().max(64).optional() }),
  z.object({ eventType: z.literal("innings_end"), reason: zText(200) }),
  z.object({ eventType: z.literal("undo"), targetEventId: z.string().max(64), reason: zText(200) }),
  z.object({ eventType: z.literal("correction"), targetEventId: z.string().max(64), reason: zText(200), replacement: DeliverySchema }),
]);
export const AppendBodySchema = z.object({
  expectedVersion: z.number().int().min(0),
  idempotencyKey: z.string().min(8).max(80),
  event: EventInputSchema,
  overrideReason: zText(300).optional(),
});

export async function loadEvents(mid: string): Promise<ScoringEvent[]> {
  const { tid } = (await import("./repo")).parseMatchId(mid);
  const keys = (await listKeys(`tournaments/${tid}/matches/${mid}/events/`)).sort();
  const out: ScoringEvent[] = [];
  for (let i = 0; i < keys.length; i += 20) {
    const chunk = await Promise.all(keys.slice(i, i + 20).map((k) => readJson<ScoringEvent>(k)));
    for (const c of chunk) if (c) out.push(c.data);
  }
  return out.sort((a, b) => a.sequence - b.sequence);
}

export interface MatchBundle {
  t: Tournament;
  m: MatchDoc;
  teams: Team[];
  ctx: MatchContext;
}

/** `withTeams: false` skips the team read on the hot per-ball path (names are only used for result wording). */
export async function loadBundle(mid: string, withTeams = true): Promise<MatchBundle> {
  const { data: m } = await readMatch(mid);
  const [{ data: t }, td] = await Promise.all([readTournament(m.tournamentId), withTeams ? readTeams(m.tournamentId).then((r) => r.data) : Promise.resolve({ teams: [] as Team[] })]);
  const rules = m.rules ?? activeRulebook(t)?.ruleset;
  if (!rules) throw bad("NO_RULEBOOK", "This tournament has no approved rulebook yet.");
  const names = Object.fromEntries(td.teams.map((x) => [x.id, x.name]));
  return { t, m, teams: td.teams, ctx: buildCtx(m, rules, names) };
}

const fixtureStatusFor = (phase: ReturnType<typeof matchProgress>["phase"], current: FixtureStatus): FixtureStatus => {
  if (["completed", "abandoned", "result_pending", "postponed", "cancelled"].includes(current)) return current;
  switch (phase) {
    case "in_progress":
    case "ready_to_complete":
      return "live";
    case "innings_break":
      return "innings_break";
    case "awaiting_innings_start":
      return "toss_pending";
    default:
      return "scheduled";
  }
};

export function initialSnapshot(ctx: MatchContext): Snapshot {
  const state = emptyMatchState(ctx);
  return { schemaVersion: 1, matchId: ctx.matchId, version: 0, state, view: buildLiveView(ctx, state), recentKeys: {}, updatedAt: nowIso() };
}

/** Rebuilds snapshot.json purely by replaying the immutable event log. */
export async function rebuildSnapshot(mid: string): Promise<Snapshot> {
  const b = await loadBundle(mid);
  const events = await loadEvents(mid);
  const state = replay(b.ctx, events);
  const recentKeys: Record<string, number> = {};
  for (const e of events.slice(-50)) recentKeys[e.idempotencyKey] = e.sequence;
  const snap: Snapshot = { schemaVersion: 1, matchId: mid, version: events.length ? events[events.length - 1].sequence : 0, state, view: buildLiveView(b.ctx, state), recentKeys, updatedAt: nowIso() };
  const cur = await readSnapshot(mid);
  await writeSnapshot(mid, snap, cur?.etag ?? null);
  return snap;
}

function ruleErr(e: unknown): never {
  if (e instanceof RuleError) throw new ApiError(422, e.code, e.message);
  throw e;
}

export async function appendEvent(mid: string, user: SessionUser, body: z.infer<typeof AppendBodySchema>) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await appendEventOnce(mid, user, body);
    } catch (e) {
      if (e instanceof ConflictError && attempt === 0) continue; // a healed/concurrent write; re-read and re-check the version once
      if (e instanceof ConflictError) throw conflict("STALE_VERSION", "The score was changed by another device. Refresh to see the latest score, then re-enter this ball.");
      throw e;
    }
  }
  throw new Error("unreachable");
}

async function appendEventOnce(mid: string, user: SessionUser, body: z.infer<typeof AppendBodySchema>) {
  const b = await loadBundle(mid, false);
  const { t, m } = b;
  let { ctx } = b;
  const ev = body.event;
  const isOrganizer = canManageTournament(user, t);
  const isScorer = isScorekeeperOf(user, m);
  if (!isOrganizer && !isScorer) throw forbidden("Only the assigned scorekeeper or the organizer can score this match.");
  if (["postponed", "cancelled", "abandoned"].includes(m.status)) throw conflict("MATCH_CLOSED", `This match is ${m.status}; scoring is closed.`);
  const finished = ["completed", "result_pending"].includes(m.status);
  const isEdit = ev.eventType === "undo" || ev.eventType === "correction";
  if (finished) {
    if (!isEdit) throw conflict("MATCH_COMPLETE", "This match is complete. Ask the organizer to apply a correction.");
    if (!isOrganizer) throw forbidden("Only the organizer can correct a completed match.");
    if (!m.correctionAuthorized && !(user.role === "admin" && body.overrideReason)) throw forbidden("Correcting a completed match needs an approved committee correction ruling (or an audited administrator override).");
  }
  if (!ctx.toss && ev.eventType === "innings_start") throw bad("NEEDS_SETUP", "Record the toss and playing XIs first.");

  let cur = await readSnapshot(mid);
  if (!cur) {
    const snap = initialSnapshot(ctx);
    const r = await writeSnapshot(mid, snap, null).catch((e) => {
      if (e instanceof ConflictError) return null;
      throw e;
    });
    cur = r ? { data: snap, etag: r.etag } : await readSnapshot(mid);
    if (!cur) throw new Error("Snapshot could not be created");
  }

  let snap = cur.data;

  const seen = snap.recentKeys[body.idempotencyKey];
  if (seen !== undefined) return { duplicate: true as const, version: snap.version, view: snap.view, progress: matchProgress(ctx, snap.state), sequence: seen };
  if (body.expectedVersion !== snap.version)
    throw conflict("STALE_VERSION", "The score has changed since your screen was last updated. Refresh to see the latest ball, then try again.", { currentVersion: snap.version });

  const seq = snap.version + 1;
  const base = { eventId: rid(12), matchId: mid, sequence: seq, createdAt: nowIso(), createdBy: user.id, idempotencyKey: body.idempotencyKey };
  const full = { ...base, ...ev } as ScoringEvent;

  // Authorization for edits to history.
  if (isEdit) {
    const events = await loadEvents(mid);
    const eff = effectiveEvents(events);
    const target = (ev as { targetEventId: string }).targetEventId;
    const isLast = eff.length > 0 && eff[eff.length - 1].eventId === target;
    if (ev.eventType === "correction" && !isOrganizer) throw forbidden("Only the organizer can correct an earlier delivery.");
    if (ev.eventType === "undo" && !isLast && !isOrganizer) throw forbidden("A scorekeeper can only undo the most recent ball. Ask the organizer to fix older deliveries.");
    if (ev.eventType === "correction") (full as { approvedBy: string }).approvedBy = user.id;
    if (ev.eventType === "correction" && finished) await audit(t.id, user, "score.correction.completed_match", mid, body.overrideReason ?? (ev as { reason: string }).reason);
    try {
      var newState = replay(ctx, [...events, full]);
    } catch (e) {
      ruleErr(e);
    }
  } else {
    if (ev.eventType === "innings_start" && !m.rules) {
      const rules = activeRulebook(t)?.ruleset;
      if (!rules) throw bad("NO_RULEBOOK", "No approved rulebook is in force.");
      const frozen = await updateMatch(mid, (x) => {
        x.rules = rules;
        x.rulesVersion = activeRulebook(t)?.version ?? null;
      });
      ctx = { ...ctx, rules: frozen.rules! };
    }
    try {
      const r = applyEvent(ctx, snap.state, full);
      if (r.derived && full.eventType === "delivery") full.derived = r.derived;
      var newState = r.state;
    } catch (e) {
      ruleErr(e);
    }
  }
  newState = newState!;

  // 1) immutable event object (create-only: a concurrent writer loses here)
  try {
    await writeJson(eventPath(mid, seq), full, { createOnly: true });
  } catch (e) {
    if (e instanceof ConflictError) {
      // Either a concurrent writer took this sequence, or an earlier request died after writing its event but
      // before updating the snapshot. Rebuilding from the event log heals the second case; the caller then retries.
      await rebuildSnapshot(mid).catch(() => undefined);
    }
    throw e;
  }
  // 2) snapshot
  const recentKeys = { ...snap.recentKeys, [body.idempotencyKey]: seq };
  const keep = Object.entries(recentKeys).sort((a, b) => b[1] - a[1]).slice(0, 60);
  const next: Snapshot = { schemaVersion: 1, matchId: mid, version: seq, state: newState, view: buildLiveView(ctx, newState), recentKeys: Object.fromEntries(keep), updatedAt: nowIso() };
  await writeSnapshot(mid, next, cur.etag);
  snap = next;

  const progress = matchProgress(ctx, newState);
  // 3) status transitions (rare writes)
  const wanted = fixtureStatusFor(progress.phase, m.status);
  if (wanted !== m.status) {
    const updated = await updateMatch(mid, (x) => {
      x.status = wanted;
    });
    await syncFixture(updated);
    if (wanted === "live" && t.status === "published") await updateTournament(t.id, (x) => {
      x.status = "in_progress";
      x.startedAt = x.startedAt ?? nowIso();
    });
  }
  if (isEdit) {
    await audit(t.id, user, ev.eventType === "undo" ? "score.undo" : "score.correction", mid, (ev as { reason: string }).reason, { targetEventId: (ev as { targetEventId: string }).targetEventId, sequence: seq });
    if (finished) await finalizeFromState(mid, true);
  }
  return { duplicate: false as const, version: seq, view: next.view, progress, sequence: seq, eventId: base.eventId };
}

/** After a correction on a completed match: rebuild calculated + official result from the corrected events. */
async function finalizeFromState(mid: string, afterCorrection: boolean) {
  const b = await loadBundle(mid);
  const snap = (await readSnapshot(mid))!.data;
  const prog = matchProgress(b.ctx, snap.state);
  await updateMatch(mid, (x) => {
    x.final = { innings: snap.state.innings };
    x.calculated = prog.proposed;
    if (afterCorrection) x.correctionAuthorized = x.correctionAuthorized;
  });
  await refreshOfficialResult(mid);
  await recomputeTournament(b.t.id);
}

export async function completeMatch(mid: string, user: SessionUser, input: { fieldingConfirmed: boolean; notes?: string }) {
  const b = await loadBundle(mid);
  if (!canManageTournament(user, b.t) && !isScorekeeperOf(user, b.m)) throw forbidden("Only the scorekeeper or organizer can complete the match.");
  if (["completed", "abandoned"].includes(b.m.status)) throw conflict("ALREADY_COMPLETE", "This match is already complete.");
  const snap = (await readSnapshot(mid))?.data;
  if (!snap) throw bad("NOT_STARTED", "Nothing has been scored yet.");
  const prog = matchProgress(b.ctx, snap.state);
  if (prog.phase !== "ready_to_complete" || !prog.proposed) throw bad("NOT_FINISHED", "The match is not finished yet. Complete both innings (and any super over) first.");
  const proposed = prog.proposed;
  const m = await updateMatch(mid, (x) => {
    x.calculated = proposed;
    x.final = { innings: snap.state.innings };
    x.fieldingConfirmed = input.fieldingConfirmed;
    if (input.notes) x.officials = { ...x.officials, notes: input.notes };
    x.completedAt = nowIso();
    x.status = proposed.requiresCase ? "result_pending" : "completed";
    x.official = proposed.requiresCase ? null : resolveOfficialResult(proposed, [], [x.teamAId, x.teamBId], b.ctx.teamNames ?? {});
  });
  await audit(b.t.id, user, "match.complete", mid, undefined, { result: proposed.summary });
  let openedCase: string | null = null;
  if (proposed.requiresCase) {
    const { openCase } = await import("./cases");
    const rules = b.ctx.rules;
    const entry = rules.decisionCatalog.find((c) => c.caseType === "tie_procedure");
    const first = entry?.outcomes.find((o) => !o.needsTeam);
    if (entry && first) {
      const c = await openCase(b.t, m, { id: "system", name: "System" }, { caseType: "tie_procedure", outcomeId: first.id, notes: proposed.requiresCase.reason, evidence: "" });
      openedCase = c.id;
    }
  }
  await refreshOfficialResult(mid);
  const derived = await recomputeTournament(b.t.id);
  return { status: proposed.requiresCase ? "result_pending" : "completed", result: proposed, openedCase, provisional: derived.provisional };
}

export async function saveMatchSetup(
  mid: string,
  user: SessionUser,
  input: { toss: { winnerTeamId: string; decision: "bat" | "bowl" } | null; xi: Record<string, string[]>; umpires?: string; notes?: string; overrideReason?: string },
) {
  const b = await loadBundle(mid).catch(async () => {
    // before the rulebook exists we still need the match for authorization
    throw bad("NO_RULEBOOK", "This tournament has no approved rulebook yet.");
  });
  const { t, m, teams } = b;
  if (!canManageTournament(user, t) && !isScorekeeperOf(user, m)) throw forbidden();
  const started = (await readSnapshot(mid))?.data.version ?? 0;
  if (started > 0) throw conflict("ALREADY_STARTED", "The match has started; the toss and playing XIs can no longer be changed.");
  if (input.toss && ![m.teamAId, m.teamBId].includes(input.toss.winnerTeamId)) throw bad("BAD_TOSS", "The toss winner must be one of the two teams.");
  const rules = b.ctx.rules;
  const overridden: string[] = [];
  for (const teamId of [m.teamAId, m.teamBId]) {
    const xi = input.xi[teamId] ?? [];
    if (xi.length === 0) continue;
    if (new Set(xi).size !== xi.length) throw bad("DUP_PLAYER", "A player is listed twice in a playing XI.");
    if (xi.length > rules.playingXI) throw bad("XI_TOO_LARGE", `A playing XI can have at most ${rules.playingXI} players.`);
    if (xi.length < 2) throw bad("XI_TOO_SMALL", "Select at least two players for each playing XI.");
    const team = teams.find((x) => x.id === teamId);
    const roster = new Set((team?.players ?? []).filter((p) => p.rosterStatus === "active").map((p) => p.id));
    for (const id of xi) if (!roster.has(id)) overridden.push(id);
  }
  if (overridden.length) {
    if (!canManageTournament(user, t) || !input.overrideReason) throw bad("NOT_IN_ROSTER", "Some selected players are not on an active roster. An organizer can override this with a reason.", { playerIds: overridden });
  }
  const out = await updateMatch(mid, (x) => {
    x.toss = input.toss;
    x.xi = { [m.teamAId]: input.xi[m.teamAId] ?? [], [m.teamBId]: input.xi[m.teamBId] ?? [] };
    x.officials = { umpires: input.umpires ?? x.officials.umpires, notes: input.notes ?? x.officials.notes };
    if (overridden.length) x.rosterOverrides.push({ at: nowIso(), by: user.id, reason: input.overrideReason as string, playerIds: overridden });
    if (x.status === "scheduled" && input.toss) x.status = "toss_pending";
  });
  if (overridden.length) await audit(t.id, user, "roster.override", mid, input.overrideReason, { playerIds: overridden });
  await syncFixture(out);
  return out;
}

export { loadBundle as _loadBundle, matchPath, zIso, listCases, approvedEffects };
