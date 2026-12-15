import { beforeEach, describe, expect, it } from "vitest";
import { ballsFromOvers, economy, oversDisplay, requiredRate, runRate, strikeRate } from "@/lib/engine/calc";
import { computeProposedResult, matchProgress, nextInningsSpec, replay, RuleError } from "@/lib/engine/scoring";
import { A, B, d, ev, makeCtx, resetSeq, run } from "./helpers";
import { emptyMatchState } from "@/lib/engine/scoring";

beforeEach(() => resetSeq());
const open = () => ev.start("a1", "a2", "b1");

describe("calculation helpers", () => {
  it("shows overs from legal balls, never as a decimal number", () => {
    expect(oversDisplay(15)).toBe("2.3");
    expect(oversDisplay(12)).toBe("2.0");
    expect(oversDisplay(0)).toBe("0.0");
    expect(ballsFromOvers("2.3")).toBe(15);
    expect(ballsFromOvers("2.6")).toBeNull();
  });
  it("computes rates only when the denominator is positive", () => {
    expect(runRate(30, 0)).toBeNull();
    expect(runRate(30, 18)).toBe(10);
    expect(requiredRate(12, 0)).toBeNull();
    expect(requiredRate(12, 12)).toBe(6);
    expect(strikeRate(10, 0)).toBeNull();
    expect(strikeRate(10, 8)).toBe(125);
    expect(economy(9, 0)).toBeNull();
    expect(economy(9, 12)).toBe(4.5);
  });
});

describe("delivery scoring", () => {
  it("scores runs, rotates strike on odd runs and counts legal balls", () => {
    const ctx = makeCtx();
    const s = run(ctx, [open(), ev.ball({ batterRuns: 1 }), ev.ball({ batterRuns: 2 })]);
    const i = s.innings[0];
    expect(i.runs).toBe(3);
    expect(i.legalBalls).toBe(2);
    // after 1 run: a2 on strike; after 2 runs (even): still a2
    expect(i.strikerId).toBe("a2");
    expect(i.batters.a1.runs).toBe(1);
    expect(i.batters.a2.runs).toBe(2);
    expect(i.batters.a2.balls).toBe(1);
  });

  it("changes ends at the end of an over (and not when the rule is off)", () => {
    const six = [...Array(6)].map(() => ev.ball());
    const on = run(makeCtx(), [open(), ...six]).innings[0];
    expect(on.strikerId).toBe("a2");
    expect(on.bowlerId).toBeNull();
    expect(on.lastOverBowlerId).toBe("b1");
    expect(on.bowlers.b1.maidens).toBe(1);
    const off = run(makeCtx({ overEndSwitch: false }), [open(), ...six]).innings[0];
    expect(off.strikerId).toBe("a1");
  });

  it("combines over-end switch with odd runs on the last ball", () => {
    const five = [...Array(5)].map(() => ev.ball());
    const i = run(makeCtx(), [open(), ...five, ev.ball({ batterRuns: 1 })]).innings[0];
    // odd run swaps to a2, over end swaps back to a1
    expect(i.strikerId).toBe("a1");
  });

  it("records a boundary without strike rotation and counts fours/sixes", () => {
    const i = run(makeCtx(), [open(), ev.ball({ batterRuns: 4, boundary: true }), ev.ball({ batterRuns: 6, boundary: true })]).innings[0];
    expect(i.runs).toBe(10);
    expect(i.batters.a1.fours).toBe(1);
    expect(i.batters.a1.sixes).toBe(1);
    expect(i.strikerId).toBe("a1");
  });

  it("running 4 (not a boundary) is not counted as a four and rotates... no, even runs keep strike", () => {
    const i = run(makeCtx(), [open(), ev.ball({ batterRuns: 4, boundary: false })]).innings[0];
    expect(i.batters.a1.fours).toBe(0);
    expect(i.strikerId).toBe("a1");
  });

  it("rejects a boundary that is not 4 or 6", () => {
    expect(() => run(makeCtx(), [open(), ev.ball({ batterRuns: 3, boundary: true })])).toThrow(RuleError);
  });

  it("wide: one penalty run, not a legal ball, not a ball faced, charged to the bowler", () => {
    const i = run(makeCtx(), [open(), ev.ball({ extra: "wide" })]).innings[0];
    expect(i.runs).toBe(1);
    expect(i.legalBalls).toBe(0);
    expect(i.extras.wides).toBe(1);
    expect(i.batters.a1.balls).toBe(0);
    expect(i.bowlers.b1.runs).toBe(1);
    expect(i.bowlers.b1.wides).toBe(1);
  });

  it("wide with extra runs run: all in wides, strike rotates on odd extra runs", () => {
    const i = run(makeCtx(), [open(), ev.ball({ extra: "wide", extraRuns: 1 })]).innings[0];
    expect(i.runs).toBe(2);
    expect(i.extras.wides).toBe(2);
    expect(i.strikerId).toBe("a2");
  });

  it("no-ball with runs off the bat: penalty + batter runs, ball faced, not legal", () => {
    const i = run(makeCtx(), [open(), ev.ball({ extra: "no_ball", batterRuns: 4, boundary: true })]).innings[0];
    expect(i.runs).toBe(5);
    expect(i.extras.noBalls).toBe(1);
    expect(i.legalBalls).toBe(0);
    expect(i.batters.a1.runs).toBe(4);
    expect(i.batters.a1.balls).toBe(1);
    expect(i.bowlers.b1.runs).toBe(5);
    expect(i.bowlers.b1.noBalls).toBe(1);
  });

  it("no-ball can be configured to not count as a ball faced", () => {
    const i = run(makeCtx({ noBallCountsAsBallFaced: false }), [open(), ev.ball({ extra: "no_ball" })]).innings[0];
    expect(i.batters.a1.balls).toBe(0);
  });

  it("configurable penalty runs and legal-ball treatment for wides", () => {
    const ctx = makeCtx({ wideRuns: 2, wideIsLegalBall: true });
    const i = run(ctx, [open(), ev.ball({ extra: "wide" })]).innings[0];
    expect(i.runs).toBe(2);
    expect(i.legalBalls).toBe(1);
  });

  it("byes and leg-byes are team extras: not batter runs, not bowler runs, legal ball", () => {
    const i = run(makeCtx(), [open(), ev.ball({ extra: "bye", extraRuns: 1 }), ev.ball({ extra: "leg_bye", extraRuns: 2 })]).innings[0];
    expect(i.runs).toBe(3);
    expect(i.extras.byes).toBe(1);
    expect(i.extras.legByes).toBe(2);
    expect(i.batters.a1.runs + i.batters.a2.runs).toBe(0);
    expect(i.bowlers.b1.runs).toBe(0);
    expect(i.legalBalls).toBe(2);
    expect(i.batters.a2.balls + i.batters.a1.balls).toBe(2);
  });

  it("no-ball plus byes", () => {
    const i = run(makeCtx(), [open(), ev.ball({ extra: "no_ball", extraRuns: 2, noBallExtraKind: "bye" })]).innings[0];
    expect(i.runs).toBe(3);
    expect(i.extras.noBalls).toBe(1);
    expect(i.extras.byes).toBe(2);
    expect(i.bowlers.b1.runs).toBe(1);
  });

  it("penalty runs add to the total and extras", () => {
    const i = run(makeCtx(), [open(), ev.penalty(5)]).innings[0];
    expect(i.runs).toBe(5);
    expect(i.extras.penalty).toBe(5);
  });

  it("free hit follows a no-ball when enabled and only allows run out", () => {
    const ctx = makeCtx({ freeHitAfterNoBall: true });
    const s = run(ctx, [open(), ev.ball({ extra: "no_ball" })]);
    expect(s.innings[0].freeHit).toBe(true);
    expect(() => run(ctx, [open(), ev.ball({ extra: "no_ball" }), ev.ball({ wicket: { type: "bowled", dismissedBatterId: "a1", incomingBatterId: "a3" } })])).toThrow(/free hit/i);
    const ok = run(ctx, [open(), ev.ball({ extra: "no_ball" }), ev.ball()]);
    expect(ok.innings[0].freeHit).toBe(false);
  });
});

describe("wickets", () => {
  it("bowled: team wicket, bowler credited, new batter takes dismissed end", () => {
    const i = run(makeCtx(), [open(), ev.ball({ wicket: { type: "bowled", dismissedBatterId: "a1", incomingBatterId: "a3" } })]).innings[0];
    expect(i.wickets).toBe(1);
    expect(i.bowlers.b1.wickets).toBe(1);
    expect(i.strikerId).toBe("a3");
    expect(i.nonStrikerId).toBe("a2");
    expect(i.batters.a1.status).toBe("out");
    expect(i.fallOfWickets).toEqual([{ wicket: 1, runs: 0, legalBalls: 1, batterId: "a1", kind: "bowled" }]);
  });

  it("requires an incoming batter unless the innings ends", () => {
    expect(() => run(makeCtx(), [open(), ev.ball({ wicket: { type: "bowled", dismissedBatterId: "a1" } })])).toThrow(/incoming batter/i);
  });

  it("run out: counts as team wicket, never credits the bowler, keeps completed runs", () => {
    // 1 run completed, non-striker a2 run out -> ends swapped: a2 was at striker end
    const i = run(makeCtx(), [open(), ev.ball({ batterRuns: 1, wicket: { type: "run_out", dismissedBatterId: "a2", incomingBatterId: "a3", fielderId: "b4" } })]).innings[0];
    expect(i.runs).toBe(1);
    expect(i.batters.a1.runs).toBe(1);
    expect(i.wickets).toBe(1);
    expect(i.bowlers.b1.wickets).toBe(0);
    expect(i.fielding.b4.runOuts).toBe(1);
    // after 1 run a2 was at striker's end and is out; a3 takes that end -> a3 on strike, a1 non-striker
    expect(i.strikerId).toBe("a3");
    expect(i.nonStrikerId).toBe("a1");
  });

  it("run out of the striker after 2 completed runs keeps ends", () => {
    const i = run(makeCtx(), [open(), ev.ball({ batterRuns: 2, wicket: { type: "run_out", dismissedBatterId: "a1", incomingBatterId: "a3" } })]).innings[0];
    expect(i.runs).toBe(2);
    expect(i.strikerId).toBe("a3");
    expect(i.nonStrikerId).toBe("a2");
  });

  it("new batter on strike rule", () => {
    const ctx = makeCtx({ newBatterPosition: "on_strike" });
    const i = run(ctx, [open(), ev.ball({ wicket: { type: "run_out", dismissedBatterId: "a2", incomingBatterId: "a3" } })]).innings[0];
    expect(i.strikerId).toBe("a3");
    expect(i.nonStrikerId).toBe("a1");
  });

  it("wide + stumping is allowed, wide + bowled is not", () => {
    const i = run(makeCtx(), [open(), ev.ball({ extra: "wide", wicket: { type: "stumped", dismissedBatterId: "a1", incomingBatterId: "a3", fielderId: "b2" } })]).innings[0];
    expect(i.wickets).toBe(1);
    expect(i.runs).toBe(1);
    expect(i.legalBalls).toBe(0);
    expect(i.bowlers.b1.wickets).toBe(1);
    expect(i.fielding.b2.stumpings).toBe(1);
    expect(() => run(makeCtx(), [open(), ev.ball({ extra: "wide", wicket: { type: "bowled", dismissedBatterId: "a1", incomingBatterId: "a3" } })])).toThrow(RuleError);
  });

  it("catch: runs do not count by default; credits fielder", () => {
    expect(() => run(makeCtx(), [open(), ev.ball({ batterRuns: 1, wicket: { type: "caught", dismissedBatterId: "a1", incomingBatterId: "a3" } })])).toThrow(RuleError);
    const i = run(makeCtx(), [open(), ev.ball({ wicket: { type: "caught", dismissedBatterId: "a1", incomingBatterId: "a3", fielderId: "b5" } })]).innings[0];
    expect(i.fielding.b5.catches).toBe(1);
  });

  it("bowler-type dismissal must be the striker", () => {
    expect(() => run(makeCtx(), [open(), ev.ball({ wicket: { type: "bowled", dismissedBatterId: "a2", incomingBatterId: "a3" } })])).toThrow(/on strike/);
  });

  it("incoming batter cannot be one who has batted", () => {
    expect(() => run(makeCtx(), [open(), ev.ball({ wicket: { type: "bowled", dismissedBatterId: "a1", incomingBatterId: "a2" } })])).toThrow(RuleError);
  });

  it("retired hurt is not a team wicket; retired out is", () => {
    const hurt = run(makeCtx(), [open(), ev.retire("a1", "hurt", "a3")]).innings[0];
    expect(hurt.wickets).toBe(0);
    expect(hurt.batters.a1.status).toBe("retired_hurt");
    expect(hurt.strikerId).toBe("a3");
    const out = run(makeCtx(), [open(), ev.retire("a2", "out", "a3")]).innings[0];
    expect(out.wickets).toBe(1);
    expect(out.bowlers.b1.wickets).toBe(0);
  });

  it("disabled dismissals are rejected", () => {
    const ctx = makeCtx({ enabledDismissals: ["bowled", "run_out"] });
    expect(() => run(ctx, [open(), ev.ball({ wicket: { type: "caught", dismissedBatterId: "a1", incomingBatterId: "a3" } })])).toThrow(/not enabled/);
  });
});

describe("bowler constraints", () => {
  it("needs a new bowler each over, not the same one, and respects the over cap", () => {
    const ctx = makeCtx();
    const over1 = [...Array(6)].map(() => ev.ball());
    expect(() => run(ctx, [open(), ...over1, ev.ball()])).toThrow(/Choose the bowler/);
    expect(() => run(ctx, [open(), ...over1, ev.ball({ bowlerId: "b1" })])).toThrow(/two overs in a row/);
    const ok = run(ctx, [open(), ...over1, ev.ball({ bowlerId: "b2" })]).innings[0];
    expect(ok.bowlerId).toBe("b2");
  });

  it("respects the maximum overs per bowler", () => {
    const ctx = makeCtx({ oversPerInnings: 6, maxOversPerBowler: 1 });
    const six = () => [...Array(6)].map(() => ev.ball());
    const lines = [open(), ...six(), ev.ball({ bowlerId: "b2" }), ...[...Array(5)].map(() => ev.ball())];
    expect(() => run(ctx, [...lines, ev.ball({ bowlerId: "b1" })])).toThrow(/maximum of 1 over/);
    expect(run(ctx, [...lines, ev.ball({ bowlerId: "b3" })]).innings[0].bowlerId).toBe("b3");
  });

  it("cannot change bowler mid-over", () => {
    expect(() => run(makeCtx(), [open(), ev.ball(), ev.ball({ bowlerId: "b2" })])).toThrow(/already in progress/);
  });

  it("counts maidens only when no runs are conceded off the bowler", () => {
    const ctx = makeCtx();
    const i = run(ctx, [open(), ev.ball({ extra: "bye", extraRuns: 1 }), ...[...Array(5)].map(() => ev.ball())]).innings[0];
    expect(i.bowlers.b1.maidens).toBe(1); // byes do not count against the bowler
    const j = run(ctx, [open(), ev.ball({ extra: "wide" }), ...[...Array(6)].map(() => ev.ball())]).innings[0];
    expect(j.bowlers.b1.maidens).toBe(0);
  });
});

describe("innings end", () => {
  it("ends when all out (XI - 1 wickets) and needs no incoming batter", () => {
    const ctx = makeCtx({ playingXI: 3, squadMax: 3, maxOversPerBowler: null });
    const ctx3 = { ...ctx, xi: { [A]: ["a1", "a2", "a3"], [B]: ["b1", "b2", "b3"] } };
    const i = run(ctx3, [
      ev.start("a1", "a2", "b1"),
      ev.ball({ wicket: { type: "bowled", dismissedBatterId: "a1", incomingBatterId: "a3" } }),
      ev.ball({ wicket: { type: "bowled", dismissedBatterId: "a3" } }),
    ]).innings[0];
    expect(i.status).toBe("completed");
    expect(i.endReason).toBe("all_out");
    expect(i.wickets).toBe(2);
  });

  it("ends when the overs are used and rejects further balls", () => {
    const ctx = makeCtx({ oversPerInnings: 1 });
    const six = [...Array(6)].map(() => ev.ball());
    const s = run(ctx, [open(), ...six]);
    expect(s.innings[0].endReason).toBe("overs_complete");
    expect(() => run(ctx, [open(), ...six, ev.ball()])).toThrow(/no innings in progress/i);
  });

  it("wides do not use up the over quota", () => {
    const ctx = makeCtx({ oversPerInnings: 1 });
    const s = run(ctx, [open(), ev.ball({ extra: "wide" }), ...[...Array(5)].map(() => ev.ball())]);
    expect(s.innings[0].status).toBe("in_progress");
  });

  it("manual end needs a reason", () => {
    expect(() => run(makeCtx(), [open(), ev.end("  ")])).toThrow(/reason/i);
    const i = run(makeCtx(), [open(), ev.end("bad light")]).innings[0];
    expect(i.endReason).toBe("manual");
  });

  it("starting a second innings sets the target and ends on reaching it", () => {
    const ctx = makeCtx({ oversPerInnings: 1 });
    const first = [open(), ev.ball({ batterRuns: 6, boundary: true }), ...[...Array(5)].map(() => ev.ball())];
    const s1 = run(ctx, first);
    expect(s1.innings[0].runs).toBe(6);
    const spec = nextInningsSpec(ctx, s1)!;
    expect(spec.battingTeamId).toBe(B);
    expect(spec.target).toBe(7);
    const second = [...first, ev.start("b1", "b2", "a1"), ev.ball({ batterRuns: 4, boundary: true }), ev.ball({ batterRuns: 4, boundary: true })];
    const s2 = run(ctx, second);
    expect(s2.innings[1].endReason).toBe("target_reached");
    const res = computeProposedResult(ctx, s2)!;
    expect(res.type).toBe("win");
    expect(res.winnerTeamId).toBe(B);
    expect(res.marginType).toBe("wickets");
    expect(res.margin).toBe(7);
    expect(res.ballsRemaining).toBe(4);
  });
});

describe("results", () => {
  const chase = (ctx = makeCtx({ oversPerInnings: 1 }), firstRuns = 6, secondRuns = 3) => {
    const evs = [
      open(),
      ev.ball({ batterRuns: firstRuns >= 6 ? 6 : firstRuns, boundary: firstRuns >= 6 }),
      ...[...Array(5)].map(() => ev.ball()),
      ev.start("b1", "b2", "a1"),
      ev.ball({ batterRuns: secondRuns === 6 ? 6 : secondRuns, boundary: secondRuns === 6 }),
      ...[...Array(5)].map(() => ev.ball()),
    ];
    return { ctx, state: run(ctx, evs) };
  };
  it("defending side wins by runs", () => {
    const { ctx, state } = chase();
    const r = computeProposedResult(ctx, state)!;
    expect(r.winnerTeamId).toBe(A);
    expect(r.marginType).toBe("runs");
    expect(r.margin).toBe(3);
    expect(matchProgress(ctx, state).phase).toBe("ready_to_complete");
  });
  it("level scores with tiePolicy 'tie' is a tie", () => {
    const { ctx, state } = chase(makeCtx({ oversPerInnings: 1, tiePolicy: "tie" }), 6, 6);
    const r = computeProposedResult(ctx, state)!;
    expect(r.type).toBe("tie");
    expect(r.requiresCase).toBeNull();
  });
  it("level scores with tiePolicy 'committee' opens a case", () => {
    const { ctx, state } = chase(makeCtx({ oversPerInnings: 1, tiePolicy: "committee" }), 6, 6);
    expect(computeProposedResult(ctx, state)!.requiresCase?.caseType).toBe("tie_procedure");
  });
  it("level scores with super over: spec chain, super-over winner, and tie after limit", () => {
    const ctx = makeCtx({ oversPerInnings: 1, tiePolicy: "super_over", superOverLimit: 1, afterSuperOverTied: "tie" });
    const { state } = chase(ctx, 6, 6);
    expect(computeProposedResult(ctx, state)).toBeNull();
    expect(matchProgress(ctx, state).phase).toBe("innings_break");
    const spec = nextInningsSpec(ctx, state)!;
    expect(spec.kind).toBe("super_over");
    expect(spec.battingTeamId).toBe(B); // team that batted second bats first in the super over
    expect(spec.wicketsLimit).toBe(2);
    // B scores 6, A scores 4 -> B wins
    const so = (a: number, b: number) => [
      ev.start("b1", "b2", "a1"),
      ev.ball({ batterRuns: a, boundary: true }),
      ...[...Array(5)].map(() => ev.ball()),
      ev.start("a1", "a2", "b1"),
      ev.ball({ batterRuns: b, boundary: true }),
      ...[...Array(5)].map(() => ev.ball()),
    ];
    resetSeq();
    const base = [open(), ev.ball({ batterRuns: 6, boundary: true }), ...[...Array(5)].map(() => ev.ball()), ev.start("b1", "b2", "a1"), ev.ball({ batterRuns: 6, boundary: true }), ...[...Array(5)].map(() => ev.ball())];
    const won = run(ctx, [...base, ...so(6, 4)]);
    const r = computeProposedResult(ctx, won)!;
    expect(r.winnerTeamId).toBe(B);
    expect(r.decidedBySuperOver).toBe(1);
    const tied = run(ctx, [...base, ...so(4, 4)]);
    expect(computeProposedResult(ctx, tied)!.type).toBe("tie");
    expect(nextInningsSpec(ctx, tied)).toBeNull();
    const ctxC = { ...ctx, rules: { ...ctx.rules, afterSuperOverTied: "committee" as const } };
    expect(computeProposedResult(ctxC, tied)!.requiresCase).not.toBeNull();
  });
  it("awards a bonus point when configured", () => {
    const ctx = makeCtx({ oversPerInnings: 1, bonus: { enabled: true, minRunMargin: 3, minBallsRemaining: null, points: 1 } });
    const { state } = chase(ctx, 6, 3);
    expect(computeProposedResult(ctx, state)!.bonusPointsTo).toBe(A);
  });
});

describe("undo, correction and replay", () => {
  it("undo removes the event from the live score and replay matches incremental state", () => {
    const ctx = makeCtx();
    const e1 = ev.ball({ batterRuns: 4, boundary: true });
    const e2 = ev.ball({ batterRuns: 1 });
    const events = [open(), e1, e2];
    const undo = ev.undo(e2.eventId);
    const state = replay(ctx, [...events, undo]);
    expect(state.innings[0].runs).toBe(4);
    expect(state.innings[0].legalBalls).toBe(1);
    expect(state.lastSequence).toBe(undo.sequence);
    const inc = run(ctx, events);
    expect(replay(ctx, events).innings).toEqual(inc.innings);
  });
  it("a correction replaces a past delivery and replays everything after it", () => {
    const ctx = makeCtx();
    const first = ev.ball({ batterRuns: 1 });
    const events = [open(), first, ev.ball({ batterRuns: 2 })];
    const correction = { ...ev.undo("x"), eventType: "correction" as const, targetEventId: first.eventId, reason: "was a 2", replacement: d({ batterRuns: 2 }), approvedBy: "org" };
    const s = replay(ctx, [...events, correction as never]);
    expect(s.innings[0].runs).toBe(4);
    expect(s.innings[0].strikerId).toBe("a1");
  });
  it("undo of something that is not live fails", () => {
    const ctx = makeCtx();
    const e1 = ev.ball();
    expect(() => replay(ctx, [open(), e1, ev.undo(e1.eventId), ev.undo(e1.eventId)])).toThrow(RuleError);
  });
  it("initial state has no innings and needs a toss when none is set", () => {
    const ctx = makeCtx({}, { toss: null });
    expect(matchProgress(ctx, emptyMatchState(ctx)).phase).toBe("needs_toss");
    expect(() => run(ctx, [open()])).toThrow(/toss/i);
  });
  it("rejects impossible setups: same batter at both ends, batter outside XI", () => {
    const ctx = makeCtx();
    expect(() => run(ctx, [ev.start("a1", "a1", "b1")])).toThrow(/different/);
    expect(() => run(ctx, [ev.start("a1", "zz", "b1")])).toThrow(/playing XI/);
    expect(() => run(ctx, [ev.start("a1", "a2", "a3")])).toThrow(/playing XI/);
  });
});
