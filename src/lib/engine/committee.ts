import type { DecisionCatalogEntry, DecisionOutcome, Ruleset } from "./rules";
import type { CaseType } from "./rules";
import type { ProposedResult, ResultType } from "./types";

/* ------------------------------------------------------------------ *
 * Committee governance: quorum, thresholds, recusal, casting vote, and
 * the rule that a decision can only be one of the outcomes the approved
 * rulebook permits. Nothing here accepts a free-text winner or score.
 * ------------------------------------------------------------------ */

export type MemberRole = "chair" | "voting" | "observer";
export interface CommitteeMember {
  userId: string;
  name: string;
  role: MemberRole;
}
export interface Governance {
  members: CommitteeMember[];
  /** Minimum number of votes (including abstentions) cast before a decision can be reached. */
  quorum: number;
  threshold: "majority" | "two_thirds" | "unanimous";
  chairCastingVote: boolean;
  allowAbstain: boolean;
  recuseInvolved: boolean;
}
export type VoteChoice = "approve" | "reject" | "abstain";
export interface Vote {
  memberId: string;
  memberName: string;
  vote: VoteChoice;
  note?: string;
  at: string;
}

export const DEFAULT_GOVERNANCE: Governance = {
  members: [],
  quorum: 2,
  threshold: "majority",
  chairCastingVote: true,
  allowAbstain: true,
  recuseInvolved: true,
};

export function eligibleVoters(gov: Governance, involvedUserIds: string[] = []): CommitteeMember[] {
  return gov.members.filter((m) => m.role !== "observer" && !(gov.recuseInvolved && involvedUserIds.includes(m.userId)));
}

export function latestVotes(votes: Vote[]): Vote[] {
  const by = new Map<string, Vote>();
  for (const v of votes) by.set(v.memberId, v);
  return [...by.values()];
}

export interface VoteEvaluation {
  status: "pending" | "approved" | "rejected";
  approve: number;
  reject: number;
  abstain: number;
  eligible: number;
  remaining: number;
  quorumMet: boolean;
  reason: string;
}

const thresholdLabel = { majority: "a majority", two_thirds: "two-thirds", unanimous: "all votes" } as const;

function passes(t: Governance["threshold"], a: number, r: number, rem: number): boolean {
  const total = a + r + rem; // pessimistic: everyone left votes reject
  switch (t) {
    case "majority": return a > total / 2;
    case "two_thirds": return a * 3 >= total * 2 && a > 0;
    case "unanimous": return r === 0 && rem === 0 && a > 0;
  }
}

export function evaluateVotes(gov: Governance, votes: Vote[], involvedUserIds: string[] = []): VoteEvaluation {
  const eligible = eligibleVoters(gov, involvedUserIds);
  const ids = new Set(eligible.map((m) => m.userId));
  const cast = latestVotes(votes).filter((v) => ids.has(v.memberId));
  const approve = cast.filter((v) => v.vote === "approve").length;
  const reject = cast.filter((v) => v.vote === "reject").length;
  const abstain = cast.filter((v) => v.vote === "abstain").length;
  const remaining = eligible.length - cast.length;
  const quorumMet = cast.length >= gov.quorum;
  const base = { approve, reject, abstain, eligible: eligible.length, remaining, quorumMet };

  if (eligible.length < gov.quorum)
    return { ...base, status: "pending", reason: `Quorum of ${gov.quorum} cannot be reached: only ${eligible.length} member(s) are eligible to vote.` };

  let decided: "approved" | "rejected" | null = null;
  let reason = "";
  if (quorumMet && passes(gov.threshold, approve, reject, remaining)) {
    decided = "approved";
    reason = `${approve} approve, ${reject} reject - ${thresholdLabel[gov.threshold]} reached.`;
  } else if (!passes(gov.threshold, approve + remaining, reject, 0) && !(remaining === 0 && approve === reject && gov.chairCastingVote)) {
    decided = "rejected";
    reason = `${approve} approve, ${reject} reject - ${thresholdLabel[gov.threshold]} can no longer be reached.`;
  } else if (remaining === 0 && approve === reject && gov.chairCastingVote) {
    const chair = eligible.find((m) => m.role === "chair");
    const cv = chair ? cast.find((v) => v.memberId === chair.userId) : undefined;
    if (cv && cv.vote !== "abstain") {
      decided = cv.vote === "approve" ? "approved" : "rejected";
      reason = `Votes level (${approve}-${reject}); the chair's casting vote was ${cv.vote}.`;
    } else {
      return { ...base, status: "pending", reason: `Votes are level (${approve}-${reject}); waiting for the chair's casting vote.` };
    }
  } else if (remaining === 0 && !quorumMet) {
    return { ...base, status: "pending", reason: "All eligible members have voted but quorum was not met." };
  }
  if (decided) {
    if (!quorumMet) return { ...base, status: "pending", reason: `Waiting for quorum (${cast.length}/${gov.quorum} votes cast).` };
    return { ...base, status: decided, reason };
  }
  return { ...base, status: "pending", reason: `${cast.length}/${eligible.length} votes cast; quorum ${gov.quorum}, needs ${thresholdLabel[gov.threshold]}.` };
}

export function validateGovernance(gov: Governance): string[] {
  const out: string[] = [];
  const voters = gov.members.filter((m) => m.role !== "observer");
  if (voters.length < 1) out.push("Add at least one voting committee member.");
  if (gov.quorum < 1) out.push("Quorum must be at least 1.");
  if (gov.quorum > voters.length) out.push(`Quorum (${gov.quorum}) is larger than the number of voting members (${voters.length}).`);
  if (gov.members.filter((m) => m.role === "chair").length > 1) out.push("Only one chair is allowed.");
  if (gov.chairCastingVote && !gov.members.some((m) => m.role === "chair")) out.push("A casting vote is enabled but no chair is set.");
  const ids = gov.members.map((m) => m.userId);
  if (new Set(ids).size !== ids.length) out.push("A member is listed twice.");
  return out;
}

/* ---------------- case proposals ---------------- */

export interface CaseProposalInput {
  caseType: CaseType;
  outcomeId: string;
  teamId?: string | null;
  adjustmentPoints?: number | null;
}

export type CaseValidation =
  | { ok: true; entry: DecisionCatalogEntry; outcome: DecisionOutcome }
  | { ok: false; code: string; message: string };

export function validateCaseProposal(rules: Ruleset, input: CaseProposalInput, matchTeamIds: string[]): CaseValidation {
  const entry = rules.decisionCatalog.find((e) => e.caseType === input.caseType);
  if (!entry) return { ok: false, code: "CASE_TYPE_NOT_PERMITTED", message: "The approved rulebook does not allow this kind of case." };
  const outcome = entry.outcomes.find((o) => o.id === input.outcomeId);
  if (!outcome) return { ok: false, code: "OUTCOME_NOT_PERMITTED", message: "That outcome is not permitted for this case type by the published rulebook." };
  if (outcome.needsTeam && (!input.teamId || !matchTeamIds.includes(input.teamId)))
    return { ok: false, code: "TEAM_REQUIRED", message: "Choose one of the two teams in this match for this outcome." };
  if (!outcome.needsTeam && input.teamId) return { ok: false, code: "TEAM_NOT_ALLOWED", message: "This outcome does not name a team." };
  if (outcome.effect.kind === "points_adjustment") {
    const p = input.adjustmentPoints;
    if (p === null || p === undefined || !Number.isFinite(p) || p === 0 || !Number.isInteger(p))
      return { ok: false, code: "ADJUSTMENT_REQUIRED", message: "Enter a whole number of points (negative to deduct)." };
    if (Math.abs(p) > rules.maxPointsAdjustment)
      return { ok: false, code: "ADJUSTMENT_TOO_LARGE", message: `The rulebook limits a points adjustment to ${rules.maxPointsAdjustment}.` };
  } else if (input.adjustmentPoints) return { ok: false, code: "ADJUSTMENT_NOT_ALLOWED", message: "This outcome does not adjust points." };
  return { ok: true, entry, outcome };
}

/* ---------------- official result ---------------- */

export interface ApprovedCaseEffect {
  caseId: string;
  decidedAt: string;
  outcomeLabel: string;
  effect: DecisionOutcome["effect"];
  teamId: string | null;
  adjustmentPoints: number | null;
}

export interface OfficialResult {
  type: ResultType;
  winnerTeamId: string | null;
  marginType: "runs" | "wickets" | null;
  margin: number | null;
  ballsRemaining: number | null;
  bonusPointsTo: string | null;
  summary: string;
  source: "calculated" | "committee";
  caseId: string | null;
}

export function resolveOfficialResult(
  calculated: ProposedResult | null,
  approved: ApprovedCaseEffect[],
  teamIds: [string, string],
  names: Record<string, string> = {},
): OfficialResult | null {
  const nm = (id: string) => names[id] ?? id;
  let official: OfficialResult | null =
    calculated && !calculated.requiresCase
      ? {
          type: calculated.type,
          winnerTeamId: calculated.winnerTeamId,
          marginType: calculated.marginType,
          margin: calculated.margin,
          ballsRemaining: calculated.ballsRemaining,
          bonusPointsTo: calculated.bonusPointsTo,
          summary: calculated.summary,
          source: "calculated",
          caseId: null,
        }
      : null;
  for (const c of [...approved].sort((a, b) => a.decidedAt.localeCompare(b.decidedAt))) {
    if (c.effect.kind !== "set_result") continue;
    const t = c.effect.resultType;
    const other = (id: string | null) => (id === teamIds[0] ? teamIds[1] : teamIds[0]);
    let winner: string | null = null;
    let summary = "";
    if (t === "awarded_win") {
      winner = c.teamId;
      summary = `${nm(c.teamId ?? "")} awarded the win by committee ruling`;
    } else if (t === "forfeit") {
      winner = other(c.teamId);
      summary = `${nm(c.teamId ?? "")} forfeited - ${nm(winner)} win by committee ruling`;
    } else if (t === "tie") summary = "Match tied (committee ruling)";
    else if (t === "no_result") summary = "No result (committee ruling)";
    else summary = "Match abandoned (committee ruling)";
    official = { type: t, winnerTeamId: winner, marginType: null, margin: null, ballsRemaining: null, bonusPointsTo: null, summary, source: "committee", caseId: c.caseId };
  }
  return official;
}

export function collectAdjustments(approved: ApprovedCaseEffect[]): { teamId: string; points: number; reason: string; caseId: string }[] {
  return approved
    .filter((c) => c.effect.kind === "points_adjustment" && c.teamId && c.adjustmentPoints)
    .map((c) => ({ teamId: c.teamId as string, points: c.adjustmentPoints as number, reason: c.outcomeLabel, caseId: c.caseId }));
}

export const canCorrectScore = (approved: ApprovedCaseEffect[]) => approved.some((c) => c.effect.kind === "authorize_correction");
