import { z } from "zod";
import { matchProgress } from "../src/lib/engine/scoring";
import { summarizeRuleset } from "../src/lib/engine/rules";
import { castVote, CaseInputSchema, proposeCase, reopenCase, VoteInputSchema, withdrawCase } from "./cases";
import { forbidden, readBody, route, zText, zId, bad } from "./http";
import { canManageTournament, committeeMember, isScorekeeperOf, requireManage, requireUser } from "./perm";
import { AppendBodySchema, appendEvent, completeMatch, loadBundle, loadEvents, rebuildSnapshot, saveMatchSetup } from "./scoringService";
import { audit, parseMatchId, readSnapshot } from "./repo";
import { stripPrivate } from "./routesTournament";
import { assertWritableTournament } from "./util";

async function authorizedBundle(mid: string, user: ReturnType<typeof requireUser>) {
  const b = await loadBundle(mid);
  if (!canManageTournament(user, b.t) && !isScorekeeperOf(user, b.m) && !committeeMember(user, b.t)) throw forbidden("You are not assigned to this match.");
  return b;
}

export const matchRoutes = [
  /** Everything the scoring console needs (authenticated). */
  route("GET", "/matches/:id/manage", async ({ params, user }) => {
    const u = requireUser(user);
    const b = await authorizedBundle(params.id, u);
    const snap = (await readSnapshot(b.m.id))?.data ?? null;
    const progress = snap ? matchProgress(b.ctx, snap.state) : matchProgress(b.ctx, { matchId: b.m.id, innings: [], lastSequence: 0 });
    return {
      match: b.m,
      tournament: { id: b.t.id, name: b.t.name, status: b.t.status, timezone: b.t.timezone },
      teams: b.teams.filter((t) => [b.m.teamAId, b.m.teamBId].includes(t.id)).map(stripPrivate),
      rules: b.ctx.rules,
      rulesSummary: summarizeRuleset(b.ctx.rules),
      snapshot: snap ? { version: snap.version, state: snap.state, view: snap.view, updatedAt: snap.updatedAt } : { version: 0, state: { matchId: b.m.id, innings: [], lastSequence: 0 }, view: null, updatedAt: null },
      progress,
      permissions: { canScore: canManageTournament(u, b.t) || isScorekeeperOf(u, b.m), isOrganizer: canManageTournament(u, b.t) },
    };
  }),

  route("PUT", "/matches/:id/setup", async ({ req, params, user }) => {
    const u = requireUser(user);
    const body = await readBody(
      req,
      z.object({
        toss: z.object({ winnerTeamId: zId, decision: z.enum(["bat", "bowl"]) }).nullable(),
        xi: z.record(zId, z.array(zId).max(15)),
        umpires: zText(200).optional(),
        notes: zText(500).optional(),
        overrideReason: zText(300).optional(),
      }),
    );
    const { t } = await loadBundle(params.id);
    assertWritableTournament(t);
    const m = await saveMatchSetup(params.id, u, body);
    return { match: m };
  }),

  route("POST", "/matches/:id/events", async ({ req, params, user }) => {
    const u = requireUser(user);
    const { t } = await loadBundle(params.id);
    assertWritableTournament(t);
    if (!["published", "in_progress", "completed"].includes(t.status)) throw bad("NOT_PUBLISHED", "The tournament has not been published yet.");
    const body = await readBody(req, AppendBodySchema);
    return appendEvent(params.id, u, body);
  }),

  route("POST", "/matches/:id/events/:eventId/undo", async ({ req, params, user }) => {
    const u = requireUser(user);
    const body = await readBody(req, z.object({ expectedVersion: z.number().int().min(0), idempotencyKey: z.string().min(8).max(80), reason: zText(200).pipe(z.string().min(3, "Give a short reason")) }));
    return appendEvent(params.id, u, { expectedVersion: body.expectedVersion, idempotencyKey: body.idempotencyKey, event: { eventType: "undo", targetEventId: params.eventId, reason: body.reason } });
  }),

  route("GET", "/matches/:id/events", async ({ params, user }) => {
    const u = requireUser(user);
    await authorizedBundle(params.id, u);
    return { events: await loadEvents(params.id) };
  }),

  route("POST", "/matches/:id/complete", async ({ req, params, user }) => {
    const u = requireUser(user);
    const body = await readBody(req, z.object({ fieldingConfirmed: z.boolean(), notes: zText(500).optional(), confirm: z.literal(true) }));
    return completeMatch(params.id, u, body);
  }),

  route("POST", "/matches/:id/rebuild", async ({ params, user }) => {
    const { t } = await loadBundle(params.id);
    const u = requireManage(user, t);
    const snap = await rebuildSnapshot(params.id);
    await audit(t.id, u, "snapshot.rebuild", params.id);
    return { version: snap.version };
  }),

  /* ---- committee cases on a match ---- */
  route("POST", "/matches/:id/decisions", async ({ req, params, user }) => {
    const u = requireUser(user);
    const body = await readBody(req, CaseInputSchema);
    return { case: await proposeCase(params.id, u, body) };
  }),
  route("POST", "/matches/:id/decisions/:caseId/votes", async ({ req, params, user }) => {
    const u = requireUser(user);
    const body = await readBody(req, VoteInputSchema);
    const { tid } = parseMatchId(params.id);
    return { case: await castVote(tid, params.caseId, u, body) };
  }),
  route("POST", "/matches/:id/decisions/:caseId/withdraw", async ({ req, params, user }) => {
    const u = requireUser(user);
    const { reason } = await readBody(req, z.object({ reason: zText(300).default("") }));
    const { tid } = parseMatchId(params.id);
    return { case: await withdrawCase(tid, params.caseId, u, reason) };
  }),
  route("POST", "/matches/:id/decisions/:caseId/reopen", async ({ req, params, user }) => {
    const u = requireUser(user);
    const { reason } = await readBody(req, z.object({ reason: zText(300).pipe(z.string().min(3)) }));
    const { tid } = parseMatchId(params.id);
    return { case: await reopenCase(tid, params.caseId, u, reason) };
  }),
];
