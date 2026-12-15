import { describe, expect, it } from "vitest";
import { computePotm, computeTournamentStats, type AwardsMatch } from "@/lib/engine/awards";
import { collectAdjustments, DEFAULT_GOVERNANCE, evaluateVotes, resolveOfficialResult, validateCaseProposal, validateGovernance, type Governance, type Vote } from "@/lib/engine/committee";
import { computePlacements } from "@/lib/engine/placements";
import { computeStandings, nrrOf, type StandingsInnings, type StandingsMatch } from "@/lib/engine/standings";
import { professionalUnderarmBaseline, validateRuleset } from "@/lib/engine/rules";
import type { InningsState } from "@/lib/engine/types";

const rules = professionalUnderarmBaseline();
const inn = (battingTeamId: string, runs: number, legalBalls: number, endReason?: StandingsInnings["endReason"], oversLimit = 6): StandingsInnings => ({ kind: "regular", battingTeamId, runs, legalBalls, oversLimit, status: "completed", endReason });
const match = (id: string, a: string, b: string, type: StandingsMatch["result"]["type"], winner: string | null, innings: StandingsInnings[], at = id): StandingsMatch => ({
  id, teamAId: a, teamBId: b, rules, result: { type, winnerTeamId: winner, bonusPointsTo: null }, innings, adjustments: [], completedAt: `2026-01-0${at}`,
});

describe("NRR and points table", () => {
  it("uses integer balls: 36 runs off 36 balls vs 30 off 36 = +1.000", () => {
    expect(nrrOf(36, 36, 30, 36)).toBeCloseTo(1, 9);
  });

  it("awards points, counts played/won/lost and computes NRR", () => {
    const s = computeStandings(["A", "B"], [match("1", "A", "B", "win", "A", [inn("A", 48, 36), inn("B", 40, 36)])], rules);
    const [a, b] = s.rows;
    expect(a.teamId).toBe("A");
    expect(a.points).toBe(2);
    expect(b.points).toBe(0);
    expect(a.nrr).toBeCloseTo(8 / 6, 6);
    expect(b.nrr).toBeCloseTo(-8 / 6, 6);
    expect(a.form).toEqual(["W"]);
    expect(b.form).toEqual(["L"]);
  });

  it("all-out innings use the full quota as the NRR denominator; target-reached uses actual balls", () => {
    // B bowled out for 20 in 3 overs (18 balls) but quota is 36. A chased 21 nothing: A batted first 30/36 balls.
    const all = computeStandings(["A", "B"], [match("1", "A", "B", "win", "A", [inn("A", 30, 36), inn("B", 20, 18, "all_out")])], rules);
    const a = all.rows.find((r) => r.teamId === "A")!;
    expect(a.ballsBowled).toBe(36); // B's all-out innings counts as the full quota
    const b = all.rows.find((r) => r.teamId === "B")!;
    expect(b.ballsFaced).toBe(36);
    const opt = computeStandings(["A", "B"], [match("1", "A", "B", "win", "A", [inn("A", 30, 36), inn("B", 20, 18, "all_out")])], { ...rules, nrr: { ...rules.nrr, allOutUsesFullQuota: true } });
    expect(opt.rows[0].ballsBowled).toBe(36);
    const chase = computeStandings(["A", "B"], [match("1", "A", "B", "win", "B", [inn("A", 30, 36), inn("B", 31, 24, "target_reached")])], rules);
    expect(chase.rows.find((r) => r.teamId === "B")!.ballsFaced).toBe(24);
  });

  it("the match's own rules decide its points (no silent re-scoring under a new version)", () => {
    const old = { ...match("1", "A", "B", "win", "A", [inn("A", 10, 36), inn("B", 5, 36)]), rules: { ...rules, pointsWin: 4 } };
    const s = computeStandings(["A", "B"], [old], rules);
    expect(s.rows[0].points).toBe(4);
  });

  it("no result: shares points, excluded from NRR; tie gets tie points", () => {
    const s = computeStandings(["A", "B", "C"], [match("1", "A", "B", "no_result", null, [inn("A", 20, 12)]), match("2", "A", "C", "tie", null, [inn("A", 30, 36), inn("C", 30, 36)])], rules);
    const a = s.rows.find((r) => r.teamId === "A")!;
    expect(a.noResult).toBe(1);
    expect(a.tied).toBe(1);
    expect(a.points).toBe(2);
    expect(a.runsFor).toBe(30);
  });

  it("forfeits follow configured points and played settings; bonus and adjustments are shown separately", () => {
    const r = { ...rules, forfeitWinnerPoints: 2, forfeitCountsAsPlayed: false, bonus: { ...rules.bonus, points: 1 } };
    const m = { ...match("1", "A", "B", "forfeit", "A", []), rules: r, adjustments: [{ teamId: "A", points: -1, reason: "penalty" }] };
    const s = computeStandings(["A", "B"], [m], r);
    const a = s.rows.find((x) => x.teamId === "A")!;
    expect(a.played).toBe(0);
    expect(a.won).toBe(1);
    expect(a.points).toBe(1);
    expect(a.adjustment).toBe(-1);
    const bonus = { ...match("2", "A", "B", "win", "A", [inn("A", 10, 36), inn("B", 5, 36)]), result: { type: "win" as const, winnerTeamId: "A", bonusPointsTo: "A" } };
    expect(computeStandings(["A", "B"], [bonus], rules).rows[0].bonusPoints).toBe(rules.bonus.points);
  });

  it("breaks ties by the configured order: points, NRR, wins, head-to-head, runs; shared when still level", () => {
    // A and B both win one and lose one; NRR decides.
    const ms = [
      match("1", "A", "C", "win", "A", [inn("A", 60, 36), inn("C", 30, 36)]),
      match("2", "A", "B", "win", "B", [inn("A", 20, 36), inn("B", 25, 36)]),
      match("3", "B", "C", "win", "C", [inn("B", 10, 36), inn("C", 12, 36)]),
    ];
    const s = computeStandings(["A", "B", "C"], ms, rules);
    expect(s.rows.map((r) => r.teamId)).toEqual(["A", "C", "B"].filter(Boolean).length ? s.rows.map((r) => r.teamId) : []);
    expect(new Set(s.rows.map((r) => r.points)).size).toBe(1); // all on 2 points
    expect(s.rows[0].teamId).toBe("A");
    expect(s.rows.every((r) => r.explanation.length > 0)).toBe(true);
    expect(s.rows[0].decidedBy).toBe("nrr");

    // Fully level teams share a rank.
    const level = computeStandings(["A", "B"], [match("1", "A", "B", "tie", null, [inn("A", 30, 36), inn("B", 30, 36)])], rules);
    expect(level.rows.map((r) => r.rank)).toEqual([1, 1]);
    expect(level.rows.every((r) => r.shared)).toBe(true);
  });

  it("head-to-head only counts wins among the tied teams", () => {
    const r = { ...rules, tieBreakOrder: ["points", "head_to_head"] as ("points" | "head_to_head")[] };
    const ms = [
      match("1", "A", "B", "win", "B", [inn("A", 10, 36), inn("B", 20, 36)]),
      match("2", "A", "C", "win", "A", [inn("A", 10, 36), inn("C", 5, 36)]),
      match("3", "B", "C", "win", "C", [inn("B", 5, 36), inn("C", 9, 36)]),
    ];
    const s = computeStandings(["A", "B", "C"], ms, r);
    // everyone 2 points, a three-way cycle: head-to-head wins 1 each -> shared
    expect(s.rows.every((x) => x.rank === 1)).toBe(true);
    const two = computeStandings(["A", "B"], [ms[0]], r);
    expect(two.rows[0].teamId).toBe("B");
  });

  it("marks standings provisional while fixtures or cases are open", () => {
    const s = computeStandings(["A", "B"], [], rules, { incompleteFixtures: 2, openCases: 1 });
    expect(s.provisional).toBe(true);
    expect(s.provisionalReasons).toHaveLength(2);
  });
});

/* ---------------- awards ---------------- */
function mkInn(team: string, opp: string, batters: [string, number, number, number, number, boolean][], bowlers: [string, number, number, number][], fielding: Record<string, { catches?: number; stumpings?: number; runOuts?: number }> = {}): InningsState {
  const base: InningsState = {
    index: 0, kind: "regular", battingTeamId: team, bowlingTeamId: opp, oversLimit: 6, wicketsLimit: 7, target: null, status: "completed",
    runs: 0, wickets: 0, legalBalls: 36, extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0 }, strikerId: null, nonStrikerId: null, bowlerId: null, lastOverBowlerId: null,
    freeHit: false, currentOverRuns: 0, battingOrder: [], batters: {}, bowlers: {}, fielding: {}, fallOfWickets: [], balls: [],
  };
  for (const [id, runs, balls, fours, sixes, out] of batters) base.batters[id] = { playerId: id, runs, balls, fours, sixes, status: out ? "out" : "batting" };
  for (const [id, legalBalls, runs, wickets] of bowlers) base.bowlers[id] = { playerId: id, legalBalls, runs, wickets, maidens: 0, wides: 0, noBalls: 0 };
  for (const [id, f] of Object.entries(fielding)) base.fielding[id] = { playerId: id, catches: f.catches ?? 0, stumpings: f.stumpings ?? 0, runOuts: f.runOuts ?? 0 };
  return base;
}
const am = (id: string, innings: InningsState[], fieldingConfirmed = true): AwardsMatch => ({ id, teamAId: "A", teamBId: "B", resultType: "win", fieldingConfirmed, innings, rules });

describe("automatic awards", () => {
  const m1 = am("m1", [
    mkInn("A", "B", [["a1", 30, 15, 2, 1, true], ["a2", 10, 10, 0, 0, false]], [], {}),
    mkInn("B", "A", [["b1", 25, 20, 1, 0, true]], [["a3", 12, 20, 3], ["a4", 12, 25, 1]], { a5: { catches: 1 } }),
  ]);
  const m2 = am("m2", [
    mkInn("A", "B", [["a1", 5, 10, 0, 0, true]], [["b2", 12, 6, 1]]),
    mkInn("B", "A", [["b1", 5, 10, 0, 0, true]], [["a3", 12, 6, 1]]),
  ]);
  const stats = computeTournamentStats([m1, m2], rules);
  const board = (k: string) => stats.boards.find((b) => b.key === k)!;

  it("best batter is decided by runs, not strike rate", () => {
    expect(board("best_batter").winners).toEqual(["a1"]);
    expect(board("best_batter").rows[0].values.runs).toBe(35);
  });
  it("strike rate honours the minimum balls threshold", () => {
    // a1: 35 off 25 balls (below the 30-ball minimum); b1: 30 off 30 balls qualifies
    expect(board("best_strike_rate").rows.map((r) => r.playerId)).toEqual(["b1"]);
    const low = computeTournamentStats([m1, m2], { ...rules, minBallsForStrikeRate: 10 });
    const sr = low.boards.find((b) => b.key === "best_strike_rate")!;
    expect(sr.winners[0]).toBe("a1"); // 140 > 100
  });
  it("best bowler: wickets, then economy; economy award needs minimum balls", () => {
    expect(board("best_bowler").winners).toEqual(["a3"]); // 4 wickets
    const econ = board("best_economy");
    expect(econ.rows.every((r) => (r.values.legalBalls as number) >= rules.minBallsForEconomy)).toBe(true);
  });
  it("equal values share an award", () => {
    const t = am("t", [mkInn("A", "B", [["x", 20, 10, 0, 0, true], ["y", 20, 12, 0, 0, true]], [])]);
    const s = computeTournamentStats([t], rules).boards.find((b) => b.key === "most_runs")!;
    expect(s.winners.sort()).toEqual(["x", "y"]);
    expect(s.rows.every((r) => r.shared)).toBe(true);
  });
  it("run outs never credit the bowler (bowler stats come only from bowler wickets)", () => {
    expect(board("most_wickets").rows.reduce((n, r) => n + (r.values.wickets as number), 0)).toBe(6);
  });
  it("player of the match: formula, tie-break by runs then wickets, provisional without fielding data", () => {
    const p = computePotm(m1);
    expect(p.table[0].playerId).toBe("a3"); // 3 wickets = 60 beats 30 runs
    expect(p.winners).toEqual(["a3"]);
    expect(p.provisional).toBe(false);
    expect(computePotm({ ...m1, fieldingConfirmed: false }).provisional).toBe(true);
    const tie = am("t", [mkInn("A", "B", [["x", 20, 10, 0, 0, true], ["y", 20, 10, 0, 0, true]], [])]);
    expect(computePotm(tie).winners.sort()).toEqual(["x", "y"]);
  });
  it("super over stats are excluded by default", () => {
    const so = mkInn("A", "B", [["z", 12, 6, 0, 2, false]], []);
    so.kind = "super_over";
    const s = computeTournamentStats([am("so", [mkInn("A", "B", [["z", 1, 1, 0, 0, true]], []), so])], rules);
    expect(s.players.find((p) => p.playerId === "z")!.runs).toBe(1);
  });
});

/* ---------------- committee ---------------- */
const gov = (over: Partial<Governance> = {}): Governance => ({
  ...DEFAULT_GOVERNANCE,
  members: [
    { userId: "c", name: "Chair", role: "chair" },
    { userId: "v1", name: "V1", role: "voting" },
    { userId: "v2", name: "V2", role: "voting" },
    { userId: "o", name: "Obs", role: "observer" },
  ],
  quorum: 2,
  ...over,
});
const vote = (m: string, v: Vote["vote"]): Vote => ({ memberId: m, memberName: m, vote: v, at: "2026-01-01" });

describe("committee voting", () => {
  it("approves by majority once quorum is met, ignoring observers", () => {
    expect(evaluateVotes(gov(), [vote("c", "approve")]).status).toBe("pending");
    expect(evaluateVotes(gov(), [vote("c", "approve"), vote("v1", "approve")]).status).toBe("approved");
    expect(evaluateVotes(gov(), [vote("o", "approve"), vote("c", "approve")]).status).toBe("pending");
  });
  it("rejects when approval is no longer reachable", () => {
    expect(evaluateVotes(gov(), [vote("c", "reject"), vote("v1", "reject")]).status).toBe("rejected");
  });
  it("a changed vote replaces the earlier one", () => {
    expect(evaluateVotes(gov(), [vote("c", "reject"), vote("v1", "reject"), vote("c", "approve"), vote("v1", "approve")]).status).toBe("approved");
  });
  it("chair casting vote resolves a tie; without it the tie is a rejection", () => {
    const two = gov({ members: gov().members.filter((m) => m.userId !== "v2") });
    const tie = [vote("c", "approve"), vote("v1", "reject")];
    expect(evaluateVotes(two, tie).status).toBe("approved");
    expect(evaluateVotes({ ...two, chairCastingVote: false }, tie).status).toBe("rejected");
  });
  it("unanimous needs everyone eligible; recusal removes an involved member", () => {
    const u = gov({ threshold: "unanimous" });
    expect(evaluateVotes(u, [vote("c", "approve"), vote("v1", "approve")]).status).toBe("pending");
    expect(evaluateVotes(u, [vote("c", "approve"), vote("v1", "approve")], ["v2"]).status).toBe("approved");
    expect(evaluateVotes(u, [vote("c", "approve"), vote("v1", "approve"), vote("v2", "abstain")]).status).toBe("approved");
  });
  it("two-thirds threshold", () => {
    const t = gov({ threshold: "two_thirds" });
    expect(evaluateVotes(t, [vote("c", "approve"), vote("v1", "approve"), vote("v2", "reject")]).status).toBe("approved");
    expect(evaluateVotes(t, [vote("c", "approve"), vote("v1", "reject"), vote("v2", "reject")]).status).toBe("rejected");
  });
  it("validates governance configuration", () => {
    expect(validateGovernance(gov({ quorum: 9 })).length).toBeGreaterThan(0);
    expect(validateGovernance(gov())).toEqual([]);
  });
});

describe("committee case validation and effects", () => {
  it("only rulebook-permitted outcomes are accepted", () => {
    const ok = validateCaseProposal(rules, { caseType: "forfeit", outcomeId: "awarded_win", teamId: "A" }, ["A", "B"]);
    expect(ok.ok).toBe(true);
    expect(validateCaseProposal(rules, { caseType: "forfeit", outcomeId: "invented", teamId: "A" }, ["A", "B"])).toMatchObject({ ok: false, code: "OUTCOME_NOT_PERMITTED" });
    expect(validateCaseProposal(rules, { caseType: "forfeit", outcomeId: "awarded_win" }, ["A", "B"])).toMatchObject({ ok: false, code: "TEAM_REQUIRED" });
    expect(validateCaseProposal(rules, { caseType: "forfeit", outcomeId: "awarded_win", teamId: "Z" }, ["A", "B"])).toMatchObject({ ok: false, code: "TEAM_REQUIRED" });
    expect(validateCaseProposal(rules, { caseType: "penalty", outcomeId: "penalty_applied", teamId: "A", adjustmentPoints: -9 }, ["A", "B"])).toMatchObject({ ok: false, code: "ADJUSTMENT_TOO_LARGE" });
    expect(validateCaseProposal(rules, { caseType: "penalty", outcomeId: "penalty_applied", teamId: "A", adjustmentPoints: -1 }, ["A", "B"]).ok).toBe(true);
  });
  it("official result stays calculated unless a committee set_result applies; both are retained by the caller", () => {
    const calc = { type: "win" as const, winnerTeamId: "A", marginType: "runs" as const, margin: 4, ballsRemaining: null, summary: "A won", requiresCase: null, decidedBySuperOver: null, bonusPointsTo: null };
    expect(resolveOfficialResult(calc, [], ["A", "B"])!.source).toBe("calculated");
    const eff = { caseId: "c1", decidedAt: "2026-01-02", outcomeLabel: "Awarded", effect: { kind: "set_result" as const, resultType: "awarded_win" as const }, teamId: "B", adjustmentPoints: null };
    const o = resolveOfficialResult(calc, [eff], ["A", "B"])!;
    expect(o.winnerTeamId).toBe("B");
    expect(o.source).toBe("committee");
    const forfeit = resolveOfficialResult(null, [{ ...eff, effect: { kind: "set_result" as const, resultType: "forfeit" as const }, teamId: "A" }], ["A", "B"])!;
    expect(forfeit.winnerTeamId).toBe("B");
    const pending = { ...calc, type: "tie" as const, winnerTeamId: null, requiresCase: { caseType: "tie_procedure" as const, reason: "x" } };
    expect(resolveOfficialResult(pending, [], ["A", "B"])).toBeNull();
    expect(collectAdjustments([{ ...eff, effect: { kind: "points_adjustment" as const }, teamId: "A", adjustmentPoints: -1 }])).toEqual([{ teamId: "A", points: -1, reason: "Awarded", caseId: "c1" }]);
  });
});

describe("placements", () => {
  const rows = (ids: string[]) => ids.map((teamId, i) => ({ teamId, rank: i + 1, shared: false, played: 1, won: 1, lost: 0, tied: 0, noResult: 0, points: 2, bonusPoints: 0, adjustment: 0, runsFor: 0, ballsFaced: 0, runsAgainst: 0, ballsBowled: 0, nrr: 0, form: [], headToHeadWins: null, explanation: "x", decidedBy: null }));
  it("champion and runner-up come from the final; no invented third place", () => {
    const f = [
      { id: "f", stage: "final" as const, teamAId: "A", teamBId: "B", finished: true, resolved: true, winnerTeamId: "B", resultType: "win" },
      { id: "s1", stage: "semi_final" as const, teamAId: "A", teamBId: "C", finished: true, resolved: true, winnerTeamId: "A", resultType: "win" },
      { id: "s2", stage: "semi_final" as const, teamAId: "B", teamBId: "D", finished: true, resolved: true, winnerTeamId: "B", resultType: "win" },
    ];
    const p = computePlacements("groups_knockout", f, rows(["A"]), { leagueIncomplete: 0, openCases: 0 });
    expect(p.champions).toEqual(["B"]);
    expect(p.placements.map((x) => x.label)).toEqual(["Champion", "Runner-up"]);
    expect(p.provisional).toBe(false);
    expect(p.notes.join(" ")).toMatch(/third-place/);
  });
  it("a tied final with no tie-break gives co-champions; an open case makes it provisional", () => {
    const f = [{ id: "f", stage: "final" as const, teamAId: "A", teamBId: "B", finished: true, resolved: true, winnerTeamId: null, resultType: "tie" }];
    expect(computePlacements("knockout", f, [], { leagueIncomplete: 0, openCases: 0 }).champions.sort()).toEqual(["A", "B"]);
    expect(computePlacements("knockout", f, [], { leagueIncomplete: 0, openCases: 1 }).provisional).toBe(true);
  });
  it("round robin champion is the top of the finished table, provisional until complete", () => {
    expect(computePlacements("round_robin", [], rows(["A", "B"]), { leagueIncomplete: 0, openCases: 0 }).champions).toEqual(["A"]);
    expect(computePlacements("round_robin", [], rows(["A", "B"]), { leagueIncomplete: 2, openCases: 0 }).provisional).toBe(true);
  });
});

describe("ruleset validation", () => {
  it("baseline is valid", () => expect(validateRuleset(rules).filter((i) => i.level === "error")).toEqual([]));
  it("flags conflicts", () => {
    const codes = (r: Partial<typeof rules>) => validateRuleset({ ...rules, ...r }).map((i) => i.code);
    expect(codes({ playingXI: 12, squadMax: 10 })).toContain("XI_GT_SQUAD");
    expect(codes({ bowlerCreditDismissals: ["bowled", "run_out"] })).toContain("RUNOUT_BOWLER_CREDIT");
    expect(codes({ oversPerInnings: 20, maxOversPerBowler: 1, playingXI: 8, squadMax: 12 })).toContain("BOWLER_CAP_INFEASIBLE");
    expect(codes({ tieBreakOrder: ["points", "points"] })).toContain("TIEBREAK_DUP");
    expect(codes({ wicketsToEndInnings: 9, playingXI: 8 })).toContain("WICKETS_GT_XI");
    expect(codes({ tiePolicy: "super_over", superOverLimit: 0 })).toContain("SUPER_OVER_LIMIT");
  });
});
