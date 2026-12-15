import { z } from "zod";
import { evaluateVotes, validateCaseProposal, type Vote } from "../src/lib/engine/committee";
import { CASE_TYPES } from "../src/lib/engine/rules";
import type { DecisionCase, MatchDoc, Tournament } from "../src/lib/domain";
import type { SessionUser } from "./auth";
import { listCases, recomputeTournament, refreshOfficialResult } from "./competition";
import { ApiError, bad, conflict, forbidden, rid, zText } from "./http";
import { audit, activeRulebook, casePath, nowIso, readCase, readMatch, readTeams, readTournament, updateMatch } from "./repo";
import { canManageTournament, committeeMember, isScorekeeperOf } from "./perm";
import { updateJson, writeJson } from "./storage";

export const CaseInputSchema = z.object({
  caseType: z.enum(CASE_TYPES),
  outcomeId: z.string().min(1).max(60),
  teamId: z.string().max(64).nullish(),
  adjustmentPoints: z.number().int().nullish(),
  notes: zText(1500),
  evidence: zText(1500).default(""),
});
export const VoteInputSchema = z.object({ vote: z.enum(["approve", "reject", "abstain"]), note: zText(500).optional() });

export async function openCase(
  t: Tournament,
  m: MatchDoc,
  actor: { id: string; name: string },
  input: { caseType: DecisionCase["caseType"]; outcomeId: string; teamId?: string | null; adjustmentPoints?: number | null; notes: string; evidence?: string },
): Promise<DecisionCase> {
  const rb = activeRulebook(t);
  const rules = m.rules ?? rb?.ruleset;
  if (!rules) throw bad("NO_RULEBOOK", "No approved rulebook is in force.");
  const v = validateCaseProposal(rules, input, [m.teamAId, m.teamBId]);
  if (!v.ok) throw new ApiError(422, v.code, v.message);
  const { data: td } = await readTeams(t.id);
  const involved = td.teams.filter((x) => [m.teamAId, m.teamBId].includes(x.id) && x.captainUserId).map((x) => x.captainUserId as string);
  const doc: DecisionCase = {
    schemaVersion: 1,
    version: 0,
    id: rid(10),
    tournamentId: t.id,
    matchId: m.id,
    caseType: input.caseType,
    ruleVersion: m.rulesVersion ?? rb?.version ?? 0,
    ruleRef: v.entry.ruleRef,
    outcomeId: v.outcome.id,
    outcomeLabel: v.outcome.label,
    effect: v.outcome.effect,
    teamId: input.teamId ?? null,
    adjustmentPoints: input.adjustmentPoints ?? null,
    notes: input.notes,
    evidence: input.evidence ?? "",
    proposedBy: actor.id,
    proposedByName: actor.name,
    proposedAt: nowIso(),
    involvedUserIds: involved,
    status: "pending",
    votes: [],
    originalCalculated: m.calculated,
    history: [{ at: nowIso(), by: actor.name, action: "opened", note: input.notes }],
  };
  await writeJson(casePath(t.id, doc.id), doc, { createOnly: true });
  await updateMatch(m.id, (x) => {
    if (!x.caseIds.includes(doc.id)) x.caseIds.push(doc.id);
  });
  await audit(t.id, actor, "case.open", m.id, input.notes, { caseId: doc.id, outcome: doc.outcomeId });
  return doc;
}

export async function proposeCase(mid: string, user: SessionUser, input: z.infer<typeof CaseInputSchema>): Promise<DecisionCase> {
  const { data: m } = await readMatch(mid);
  const { data: t } = await readTournament(m.tournamentId);
  const { data: td } = await readTeams(t.id);
  const captainOf = td.teams.some((x) => x.captainUserId === user.id && [m.teamAId, m.teamBId].includes(x.id));
  const allowed = canManageTournament(user, t) || isScorekeeperOf(user, m) || !!committeeMember(user, t) || captainOf;
  if (!allowed) throw forbidden("You cannot open a case for this match.");
  // Captains may only raise a protest / flag a discrepancy.
  if (captainOf && !canManageTournament(user, t) && !committeeMember(user, t) && !isScorekeeperOf(user, m) && !["protest", "score_correction"].includes(input.caseType))
    throw forbidden("Captains can raise a protest or flag a score discrepancy.");
  const c = await openCase(t, m, user, input);
  await recomputeTournament(t.id); // open cases make dependent tables provisional
  return c;
}

export async function castVote(tid: string, cid: string, user: SessionUser, input: z.infer<typeof VoteInputSchema>) {
  const { data: t } = await readTournament(tid);
  const member = committeeMember(user, t);
  if (!member || member.role === "observer") throw forbidden("Only voting members of the rules committee can vote.");
  let result!: DecisionCase;
  let becameApproved = false;
  await updateJson<DecisionCase>(casePath(tid, cid), (c) => {
    if (!["pending", "reopened"].includes(c.status)) throw conflict("CASE_CLOSED", `This case is already ${c.status}.`);
    if (t.committee.recuseInvolved && c.involvedUserIds.includes(user.id)) throw forbidden("You are involved in this case and must recuse yourself.");
    if (input.vote === "abstain" && !t.committee.allowAbstain) throw bad("NO_ABSTAIN", "This committee does not allow abstaining.");
    const vote: Vote = { memberId: user.id, memberName: user.name, vote: input.vote, note: input.note, at: nowIso() };
    c.votes.push(vote); // every vote revision is kept
    const roundStart = [...c.history].reverse().find((h) => h.action === "reopened")?.at ?? "";
    const round = c.votes.filter((v) => v.at >= roundStart);
    const ev = evaluateVotes(t.committee, round, c.involvedUserIds);
    c.history.push({ at: vote.at, by: user.name, action: `voted ${input.vote}`, note: input.note });
    if (ev.status !== "pending") {
      c.status = ev.status;
      c.decidedAt = nowIso();
      c.finalReason = ev.reason;
      c.history.push({ at: c.decidedAt, by: "Committee", action: ev.status, note: ev.reason });
      becameApproved = ev.status === "approved";
    }
    result = c;
  });
  await audit(tid, user, "case.vote", result.matchId, input.note, { caseId: cid, vote: input.vote, status: result.status });
  if (result.status === "approved" || becameApproved) {
    await refreshOfficialResult(result.matchId);
    await audit(tid, { id: "system", name: "System" }, "case.applied", result.matchId, result.finalReason, { caseId: cid, outcome: result.outcomeId });
  }
  await recomputeTournament(tid);
  return result;
}

export async function withdrawCase(tid: string, cid: string, user: SessionUser, reason: string) {
  const { data: t } = await readTournament(tid);
  const { data: c0 } = await readCase(tid, cid);
  if (!(canManageTournament(user, t) || c0.proposedBy === user.id)) throw forbidden("Only the proposer or the organizer can withdraw a case.");
  const out = await updateJson<DecisionCase>(casePath(tid, cid), (c) => {
    if (c.status !== "pending" && c.status !== "reopened") throw conflict("CASE_CLOSED", `This case is already ${c.status}.`);
    c.status = "withdrawn";
    c.decidedAt = nowIso();
    c.finalReason = reason;
    c.history.push({ at: c.decidedAt, by: user.name, action: "withdrawn", note: reason });
  });
  await audit(tid, user, "case.withdraw", out.matchId, reason, { caseId: cid });
  await recomputeTournament(tid);
  return out;
}

/** Appeals: only when the approved rulebook enables them. Earlier votes and the earlier decision stay on record. */
export async function reopenCase(tid: string, cid: string, user: SessionUser, reason: string) {
  const { data: t } = await readTournament(tid);
  const { data: c0 } = await readCase(tid, cid);
  const { data: m } = await readMatch(c0.matchId);
  const rules = m.rules ?? activeRulebook(t)?.ruleset;
  if (!rules?.appealsEnabled) throw conflict("APPEALS_DISABLED", "The rulebook does not allow appeals.");
  if (!(canManageTournament(user, t) || committeeMember(user, t))) throw forbidden();
  const out = await updateJson<DecisionCase>(casePath(tid, cid), (c) => {
    if (!["approved", "rejected"].includes(c.status)) throw conflict("NOT_DECIDED", "Only a decided case can be reopened.");
    c.history.push({ at: nowIso(), by: user.name, action: "reopened", note: reason });
    c.status = "reopened";
    c.decidedAt = undefined;
  });
  await audit(tid, user, "case.reopen", out.matchId, reason, { caseId: cid });
  await refreshOfficialResult(out.matchId);
  await recomputeTournament(tid);
  return out;
}

export { listCases };
