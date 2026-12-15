import { countsAsTeamWicket, resolveWicketsLimit, type DismissalType } from "./rules";
import type {
  BallRecord,
  BatterStat,
  BowlerStat,
  CorrectionEvent,
  DeliveryEvent,
  DeliveryInput,
  DerivedDeliveryFlags,
  InningsSpec,
  InningsState,
  MatchContext,
  MatchProgress,
  MatchState,
  ProposedResult,
  ScoringEvent,
} from "./types";

export class RuleError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "RuleError";
  }
}
const fail = (code: string, message: string): never => {
  throw new RuleError(code, message);
};

export function emptyMatchState(ctx: MatchContext): MatchState {
  return { matchId: ctx.matchId, innings: [], lastSequence: 0 };
}

const clone = <T>(v: T): T => structuredClone(v);

/* ------------------------------------------------------------------ *
 * Innings sequencing (regular innings, then super-over pairs)
 * ------------------------------------------------------------------ */

export function nextInningsSpec(ctx: MatchContext, state: MatchState): InningsSpec | null {
  const { rules } = ctx;
  const regular = state.innings.filter((i) => i.kind === "regular");
  const supers = state.innings.filter((i) => i.kind === "super_over");
  const last = state.innings[state.innings.length - 1];
  if (last && last.status === "in_progress") return null;
  const other = (t: string) => (t === ctx.teamAId ? ctx.teamBId : ctx.teamAId);
  const wl = (team: string, cap?: number) => {
    const xi = ctx.xi[team]?.length ?? rules.playingXI;
    const base = resolveWicketsLimit(rules, xi);
    return cap ? Math.min(cap, xi - 1) : base;
  };

  if (regular.length === 0) {
    if (!ctx.toss) return null;
    const batting = ctx.toss.decision === "bat" ? ctx.toss.winnerTeamId : other(ctx.toss.winnerTeamId);
    return {
      index: 0,
      kind: "regular",
      battingTeamId: batting,
      bowlingTeamId: other(batting),
      oversLimit: ctx.scheduledOvers,
      wicketsLimit: wl(batting),
      target: null,
    };
  }
  if (regular.length === 1) {
    const first = regular[0];
    const batting = first.bowlingTeamId;
    return {
      index: state.innings.length,
      kind: "regular",
      battingTeamId: batting,
      bowlingTeamId: first.battingTeamId,
      oversLimit: ctx.scheduledOvers,
      wicketsLimit: wl(batting),
      target: first.runs + 1,
    };
  }
  // Two regular innings are complete.
  const [r1, r2] = regular;
  if (r1.runs !== r2.runs || rules.tiePolicy !== "super_over") return null;
  // Super-over pairs.
  const pairsStarted = Math.ceil(supers.length / 2);
  if (supers.length % 2 === 1) {
    // second innings of a pair
    const first = supers[supers.length - 1];
    const batting = first.bowlingTeamId;
    return {
      index: state.innings.length,
      kind: "super_over",
      battingTeamId: batting,
      bowlingTeamId: first.battingTeamId,
      oversLimit: rules.superOverOvers,
      wicketsLimit: wl(batting, rules.superOverWickets),
      target: first.runs + 1,
    };
  }
  // Even count: either no super over yet, or last pair finished.
  if (supers.length >= 2) {
    const a = supers[supers.length - 2];
    const b = supers[supers.length - 1];
    if (a.runs !== b.runs) return null; // decided
  }
  if (pairsStarted >= rules.superOverLimit) return null;
  const prevSecondBatting = supers.length ? supers[supers.length - 1].battingTeamId : r2.battingTeamId;
  const batting = prevSecondBatting;
  return {
    index: state.innings.length,
    kind: "super_over",
    battingTeamId: batting,
    bowlingTeamId: other(batting),
    oversLimit: rules.superOverOvers,
    wicketsLimit: wl(batting, rules.superOverWickets),
    target: null,
  };
}

/* ------------------------------------------------------------------ *
 * Event application
 * ------------------------------------------------------------------ */

function currentInnings(state: MatchState): InningsState {
  const inn = state.innings[state.innings.length - 1];
  if (!inn || inn.status !== "in_progress") return fail("NO_ACTIVE_INNINGS", "There is no innings in progress. Start the next innings first.");
  return inn;
}

function newBatter(id: string): BatterStat {
  return { playerId: id, runs: 0, balls: 0, fours: 0, sixes: 0, status: "batting" };
}
function bowlerOf(inn: InningsState, id: string): BowlerStat {
  return (inn.bowlers[id] ??= { playerId: id, legalBalls: 0, runs: 0, wickets: 0, maidens: 0, wides: 0, noBalls: 0 });
}

function checkEnd(inn: InningsState): void {
  if (inn.status === "completed") return;
  if (inn.target !== null && inn.runs >= inn.target) {
    inn.status = "completed";
    inn.endReason = "target_reached";
  } else if (inn.wickets >= inn.wicketsLimit) {
    inn.status = "completed";
    inn.endReason = "all_out";
  } else if (inn.legalBalls >= inn.oversLimit * 6) {
    inn.status = "completed";
    inn.endReason = "overs_complete";
  }
}

function ballLabel(d: DeliveryInput, wideRuns: number, noBallRuns: number): { label: string; description: string } {
  const w = d.wicket ? "W" : "";
  const wd = d.wicket ? `, wicket (${d.wicket.type.replaceAll("_", " ")})` : "";
  const plus = (n: number) => (n > 0 ? `+${n}` : "");
  switch (d.extra) {
    case "wide": {
      const t = wideRuns + d.extraRuns;
      return { label: `Wd${t > 1 ? t : ""}${w}`, description: `Wide, ${t} run${t === 1 ? "" : "s"}${wd}` };
    }
    case "no_ball": {
      const sub = d.extraRuns > 0 ? (d.noBallExtraKind === "leg_bye" ? "LB" : "B") + d.extraRuns : "";
      const tail = d.batterRuns > 0 ? plus(d.batterRuns) : sub ? `+${sub}` : "";
      return { label: `Nb${tail}${w}`, description: `No-ball${d.batterRuns ? `, ${d.batterRuns} off the bat` : ""}${d.extraRuns ? `, ${d.extraRuns} ${d.noBallExtraKind === "leg_bye" ? "leg-bye" : "bye"}${d.extraRuns === 1 ? "" : "s"}` : ""}${wd}` };
    }
    case "bye":
      return { label: `B${d.extraRuns}${w}`, description: `${d.extraRuns} bye${d.extraRuns === 1 ? "" : "s"}${wd}` };
    case "leg_bye":
      return { label: `LB${d.extraRuns}${w}`, description: `${d.extraRuns} leg-bye${d.extraRuns === 1 ? "" : "s"}${wd}` };
    default:
      if (d.wicket) return { label: d.batterRuns ? `W${d.batterRuns}` : "W", description: `Wicket (${d.wicket.type.replaceAll("_", " ")})${d.batterRuns ? `, ${d.batterRuns} run${d.batterRuns === 1 ? "" : "s"} completed` : ""}` };
      return { label: String(d.batterRuns), description: d.batterRuns === 0 ? "Dot ball" : `${d.batterRuns} run${d.batterRuns === 1 ? "" : "s"}${d.boundary ? " (boundary)" : ""}` };
  }
}

const BOWLER_ONLY: DismissalType[] = ["bowled", "caught", "stumped", "hit_wicket"];

function validateDeliveryShape(ctx: MatchContext, inn: InningsState, d: DeliveryInput): void {
  const { rules } = ctx;
  const ints = [d.batterRuns, d.extraRuns];
  if (ints.some((n) => !Number.isInteger(n) || n < 0)) fail("BAD_RUNS", "Runs must be whole numbers, zero or more.");
  if (d.batterRuns > 6) fail("BAD_RUNS", "A batter cannot score more than 6 off one ball.");
  if (d.extraRuns > 8) fail("BAD_RUNS", "Extra runs on one ball cannot exceed 8.");
  switch (d.extra) {
    case null:
      if (d.extraRuns !== 0) fail("BAD_EXTRA", "Extra runs were entered without choosing an extra type.");
      break;
    case "wide":
      if (d.batterRuns !== 0) fail("BAD_EXTRA", "A wide cannot have runs off the bat. Enter additional runs as 'extra runs'.");
      break;
    case "bye":
    case "leg_bye":
      if (d.batterRuns !== 0) fail("BAD_EXTRA", "Byes and leg-byes cannot have runs off the bat.");
      if (d.extraRuns < 1 && !d.wicket) fail("BAD_EXTRA", "Enter how many byes / leg-byes were run (a dot ball is a normal 0).");
      break;
    case "no_ball":
      if (d.extraRuns > 0) {
        if (!d.noBallExtraKind) fail("BAD_EXTRA", "Say whether the runs off the no-ball were byes or leg-byes.");
        if (d.batterRuns !== 0) fail("BAD_EXTRA", "Runs off a no-ball are either off the bat or byes/leg-byes, not both.");
      }
      break;
  }
  if (d.boundary) {
    const runs = d.extra === "bye" || d.extra === "leg_bye" || d.extra === "wide" || (d.extra === "no_ball" && d.extraRuns > 0) ? d.extraRuns : d.batterRuns;
    if (!rules.boundaryValues.includes(runs)) fail("BAD_BOUNDARY", `A boundary must be worth ${rules.boundaryValues.join(" or ")} runs.`);
    if (d.wicket) fail("BAD_BOUNDARY", "A boundary cannot be scored on a ball that also has a wicket.");
  }
  if (d.wicket) {
    const w = d.wicket;
    if (["retired_hurt", "retired_out"].includes(w.type)) fail("USE_RETIRE", "Use the 'Retire batter' action for a retirement.");
    if (!rules.enabledDismissals.includes(w.type)) fail("DISMISSAL_DISABLED", `${w.type.replaceAll("_", " ")} is not enabled in this tournament's rules.`);
    if (d.extra === "wide" && !rules.dismissalsOnWide.includes(w.type)) fail("DISMISSAL_ON_WIDE", `${w.type.replaceAll("_", " ")} is not allowed off a wide.`);
    if (d.extra === "no_ball" && !rules.dismissalsOnNoBall.includes(w.type)) fail("DISMISSAL_ON_NOBALL", `${w.type.replaceAll("_", " ")} is not allowed off a no-ball.`);
    if (inn.freeHit && !["run_out", "obstructing_field"].includes(w.type)) fail("DISMISSAL_ON_FREE_HIT", "Only a run out or obstructing the field is allowed on a free hit.");
    if (BOWLER_ONLY.includes(w.type)) {
      if (w.dismissedBatterId !== inn.strikerId) fail("WRONG_BATTER", `${w.type.replaceAll("_", " ")} can only dismiss the batter on strike.`);
      const runsAllowed = w.type === "caught" && rules.runsCountOnCatch;
      if (!runsAllowed && (d.batterRuns !== 0 || d.extraRuns !== 0)) fail("RUNS_ON_BOWLER_WICKET", "No runs can be completed on a bowled, caught, stumped or hit-wicket dismissal.");
    }
    if (w.type === "caught" && d.extra && d.extra !== "no_ball") fail("BAD_EXTRA", "A catch cannot happen off a wide, bye or leg-bye.");
    if (w.type === "stumped" && d.extra !== null && d.extra !== "wide") fail("BAD_EXTRA", "A stumping can only be off a normal delivery or a wide.");
    if (w.dismissedBatterId !== inn.strikerId && w.dismissedBatterId !== inn.nonStrikerId) fail("WRONG_BATTER", "The dismissed batter must be one of the two batters at the crease.");
    if (w.fielderId && !(ctx.xi[inn.bowlingTeamId] ?? []).includes(w.fielderId)) fail("BAD_FIELDER", "The fielder must be in the fielding team's playing XI.");
  }
}

function chooseBowler(ctx: MatchContext, inn: InningsState, d: DeliveryInput): void {
  const { rules } = ctx;
  if (inn.bowlerId) {
    if (d.bowlerId && d.bowlerId !== inn.bowlerId) fail("BOWLER_CHANGE_MID_OVER", "The over is already in progress with another bowler.");
    return;
  }
  if (!d.bowlerId) fail("BOWLER_REQUIRED", "Choose the bowler for this over.");
  const id = d.bowlerId as string;
  if (!(ctx.xi[inn.bowlingTeamId] ?? []).includes(id)) fail("BAD_BOWLER", "The bowler must be in the fielding team's playing XI.");
  if (!rules.consecutiveOversByBowler && inn.lastOverBowlerId === id) fail("CONSECUTIVE_OVERS", "The same bowler cannot bowl two overs in a row.");
  const cap = inn.kind === "super_over" ? null : rules.maxOversPerBowler;
  if (cap !== null && (inn.bowlers[id]?.legalBalls ?? 0) + 1 > cap * 6) fail("BOWLER_QUOTA", `That bowler has already bowled the maximum of ${cap} over(s).`);
  inn.bowlerId = id;
}

function swapEnds(inn: InningsState) {
  [inn.strikerId, inn.nonStrikerId] = [inn.nonStrikerId, inn.strikerId];
}

function bringInBatter(ctx: MatchContext, inn: InningsState, id: string | undefined, required: boolean): string | null {
  if (!id) {
    if (required) fail("INCOMING_BATTER_REQUIRED", "Choose the incoming batter.");
    return null;
  }
  if (!(ctx.xi[inn.battingTeamId] ?? []).includes(id)) fail("BAD_BATTER", "The incoming batter must be in the batting team's playing XI.");
  if (inn.batters[id]) fail("BATTER_ALREADY_USED", "That batter has already batted in this innings.");
  inn.batters[id] = newBatter(id);
  inn.battingOrder.push(id);
  return id;
}

function applyDelivery(ctx: MatchContext, state: MatchState, ev: DeliveryEvent): DerivedDeliveryFlags {
  const { rules } = ctx;
  const inn = currentInnings(state);
  const d = ev.delivery;
  if (!inn.strikerId || !inn.nonStrikerId) fail("NO_BATTERS", "Batters are not set.");
  validateDeliveryShape(ctx, inn, d);
  chooseBowler(ctx, inn, d);
  const bowler = bowlerOf(inn, inn.bowlerId as string);
  const striker = inn.batters[inn.strikerId as string];

  const isWide = d.extra === "wide";
  const isNoBall = d.extra === "no_ball";
  const legal = !(isWide && !rules.wideIsLegalBall) && !(isNoBall && !rules.noBallIsLegalBall);
  const countsBallFaced = !isWide || rules.wideIsLegalBall ? (isNoBall ? rules.noBallCountsAsBallFaced : true) : false;

  // ---- runs ----
  let teamRuns = d.batterRuns;
  let bowlerRuns = d.batterRuns;
  if (isWide) {
    const t = rules.wideRuns + d.extraRuns;
    inn.extras.wides += t;
    teamRuns = t;
    bowlerRuns = t;
    bowler.wides += 1;
  } else if (isNoBall) {
    inn.extras.noBalls += rules.noBallRuns;
    teamRuns = rules.noBallRuns + d.batterRuns + d.extraRuns;
    bowlerRuns = rules.noBallRuns + d.batterRuns;
    if (d.extraRuns) inn.extras[d.noBallExtraKind === "leg_bye" ? "legByes" : "byes"] += d.extraRuns;
    bowler.noBalls += 1;
  } else if (d.extra === "bye") {
    inn.extras.byes += d.extraRuns;
    teamRuns = d.extraRuns;
    bowlerRuns = 0;
  } else if (d.extra === "leg_bye") {
    inn.extras.legByes += d.extraRuns;
    teamRuns = d.extraRuns;
    bowlerRuns = 0;
  }
  inn.runs += teamRuns;
  bowler.runs += bowlerRuns;
  inn.currentOverRuns += bowlerRuns;
  striker.runs += d.batterRuns;
  if (d.boundary && d.batterRuns > 0 && (!d.extra || d.extra === "no_ball")) {
    if (d.batterRuns === 4) striker.fours += 1;
    if (d.batterRuns === 6) striker.sixes += 1;
  }
  if (countsBallFaced) striker.balls += 1;

  // ---- legal ball / over bookkeeping ----
  const overIndex = Math.floor(inn.legalBalls / 6);
  if (legal) {
    inn.legalBalls += 1;
    bowler.legalBalls += 1;
  }
  const overEnded = legal && inn.legalBalls % 6 === 0;

  // ---- strike rotation from completed runs ----
  const runsRun = d.boundary ? 0 : d.batterRuns + d.extraRuns;
  const originalStriker = inn.strikerId as string;
  const crossed = runsRun % 2 === 1;
  let strikerEnd = crossed ? (inn.nonStrikerId as string) : originalStriker;
  let nonStrikerEnd = crossed ? originalStriker : (inn.nonStrikerId as string);

  // ---- wicket ----
  let bowlerWicket = false;
  if (d.wicket) {
    const w = d.wicket;
    const out = inn.batters[w.dismissedBatterId];
    out.status = "out";
    const credit = rules.bowlerCreditDismissals.includes(w.type) && w.type !== "run_out";
    out.dismissal = { type: w.type, bowlerId: credit ? bowler.playerId : undefined, fielderId: w.fielderId };
    if (countsAsTeamWicket(w.type)) inn.wickets += 1;
    if (credit) {
      bowler.wickets += 1;
      bowlerWicket = true;
    }
    inn.fallOfWickets.push({ wicket: inn.wickets, runs: inn.runs, legalBalls: inn.legalBalls, batterId: w.dismissedBatterId, kind: w.type });
    if (w.fielderId) {
      const f = (inn.fielding[w.fielderId] ??= { playerId: w.fielderId, catches: 0, stumpings: 0, runOuts: 0 });
      if (w.type === "caught") f.catches += 1;
      else if (w.type === "stumped") f.stumpings += 1;
      else if (w.type === "run_out") f.runOuts += 1;
    }
    // Wicket / target may end the innings; evaluate before demanding an incoming batter.
    const probe = { ...inn, status: inn.status } as InningsState;
    checkEnd(probe);
    const ends = probe.status === "completed";
    const incoming = bringInBatter(ctx, inn, w.incomingBatterId, !ends);
    if (incoming) {
      const dismissedAtStrikerEnd = strikerEnd === w.dismissedBatterId;
      if (rules.newBatterPosition === "on_strike") {
        const prevStriker = strikerEnd;
        strikerEnd = incoming;
        if (!dismissedAtStrikerEnd) nonStrikerEnd = prevStriker;
      } else if (dismissedAtStrikerEnd) strikerEnd = incoming;
      else nonStrikerEnd = incoming;
    }
  }

  // ---- apply positions, over end switch ----
  inn.strikerId = strikerEnd;
  inn.nonStrikerId = nonStrikerEnd;
  if (overEnded && rules.overEndSwitch) swapEnds(inn);

  // ---- free hit ----
  if (rules.freeHitAfterNoBall) {
    if (isNoBall) inn.freeHit = true;
    else if (legal) inn.freeHit = false;
  }

  // ---- ball record ----
  const lbl = ballLabel(d, rules.wideRuns, rules.noBallRuns);
  const rec: BallRecord = {
    eventId: ev.eventId,
    sequence: ev.sequence,
    over: overIndex,
    legal,
    label: lbl.label,
    description: lbl.description,
    runs: teamRuns,
    wicket: !!d.wicket,
    boundary: d.boundary,
    bowlerId: bowler.playerId,
    strikerId: originalStriker,
  };
  inn.balls.push(rec);

  // ---- over completed: maiden, bowler release ----
  if (overEnded) {
    if (rules.maidensEnabled && inn.currentOverRuns === 0) bowler.maidens += 1;
    inn.currentOverRuns = 0;
    inn.lastOverBowlerId = bowler.playerId;
    inn.bowlerId = null;
  }
  checkEnd(inn);

  return {
    isLegalBall: legal,
    countsAsBallFaced: countsBallFaced,
    countsAsBowlerRuns: bowlerRuns,
    countsAsBowlerWicket: bowlerWicket,
    teamRuns,
    overEnded,
  };
}

function applyEventInPlace(ctx: MatchContext, state: MatchState, ev: ScoringEvent): void {
  const { rules } = ctx;
  switch (ev.eventType) {
    case "innings_start": {
      const last = state.innings[state.innings.length - 1];
      if (last && last.status === "in_progress") fail("INNINGS_IN_PROGRESS", "An innings is already in progress.");
      const spec = nextInningsSpec(ctx, state);
      if (!spec) fail("NO_NEXT_INNINGS", ctx.toss ? "There is no further innings to start for this match." : "Record the toss before starting the first innings.");
      const s = spec as InningsSpec;
      const bat = ctx.xi[s.battingTeamId] ?? [];
      const bowl = ctx.xi[s.bowlingTeamId] ?? [];
      if (bat.length < 2 || bowl.length < 1) fail("NO_XI", "Both playing XIs must be selected before the innings starts.");
      if (ev.strikerId === ev.nonStrikerId) fail("SAME_BATTER", "The striker and non-striker must be different players.");
      if (!bat.includes(ev.strikerId) || !bat.includes(ev.nonStrikerId)) fail("BAD_BATTER", "Opening batters must be in the batting team's playing XI.");
      if (!bowl.includes(ev.bowlerId)) fail("BAD_BOWLER", "The opening bowler must be in the fielding team's playing XI.");
      const inn: InningsState = {
        index: s.index,
        kind: s.kind,
        battingTeamId: s.battingTeamId,
        bowlingTeamId: s.bowlingTeamId,
        oversLimit: s.oversLimit,
        wicketsLimit: s.wicketsLimit,
        target: s.target,
        status: "in_progress",
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0 },
        strikerId: ev.strikerId,
        nonStrikerId: ev.nonStrikerId,
        bowlerId: null,
        lastOverBowlerId: null,
        freeHit: false,
        currentOverRuns: 0,
        battingOrder: [ev.strikerId, ev.nonStrikerId],
        batters: { [ev.strikerId]: newBatter(ev.strikerId), [ev.nonStrikerId]: newBatter(ev.nonStrikerId) },
        bowlers: {},
        fielding: {},
        fallOfWickets: [],
        balls: [],
      };
      state.innings.push(inn);
      chooseBowler(ctx, inn, { bowlerId: ev.bowlerId, batterRuns: 0, boundary: false, extra: null, extraRuns: 0 });
      bowlerOf(inn, ev.bowlerId);
      return;
    }
    case "delivery": {
      applyDelivery(ctx, state, ev);
      return;
    }
    case "penalty": {
      const inn = currentInnings(state);
      if (!Number.isInteger(ev.runs) || ev.runs < 1 || ev.runs > 10) fail("BAD_PENALTY", "Penalty runs must be between 1 and 10.");
      if (!ev.reason?.trim()) fail("REASON_REQUIRED", "Give a reason for the penalty runs.");
      inn.runs += ev.runs;
      inn.extras.penalty += ev.runs;
      checkEnd(inn);
      return;
    }
    case "retire": {
      const inn = currentInnings(state);
      const b = inn.batters[ev.batterId];
      if (!b || (ev.batterId !== inn.strikerId && ev.batterId !== inn.nonStrikerId)) fail("WRONG_BATTER", "The retiring batter must be at the crease.");
      const type: DismissalType = ev.kind === "hurt" ? "retired_hurt" : "retired_out";
      if (!rules.enabledDismissals.includes(type)) fail("DISMISSAL_DISABLED", `${type.replaceAll("_", " ")} is not enabled in this tournament's rules.`);
      b.status = ev.kind === "hurt" ? "retired_hurt" : "out";
      b.dismissal = { type };
      if (countsAsTeamWicket(type)) {
        inn.wickets += 1;
        inn.fallOfWickets.push({ wicket: inn.wickets, runs: inn.runs, legalBalls: inn.legalBalls, batterId: ev.batterId, kind: type });
      }
      const probe = { ...inn } as InningsState;
      checkEnd(probe);
      const incoming = bringInBatter(ctx, inn, ev.incomingBatterId, probe.status !== "completed");
      if (incoming) {
        if (inn.strikerId === ev.batterId) inn.strikerId = incoming;
        else inn.nonStrikerId = incoming;
      }
      checkEnd(inn);
      return;
    }
    case "innings_end": {
      const inn = currentInnings(state);
      if (!ev.reason?.trim()) fail("REASON_REQUIRED", "Give a reason for ending the innings early.");
      inn.status = "completed";
      inn.endReason = "manual";
      inn.endNote = ev.reason;
      return;
    }
    default:
      fail("BAD_EVENT", "Undo and correction events are resolved before replay.");
  }
}

/** Applies one non-undo event to a copy of the state. Throws RuleError when the event is invalid. */
export function applyEvent(ctx: MatchContext, state: MatchState, ev: ScoringEvent): { state: MatchState; derived?: DerivedDeliveryFlags } {
  const next = clone(state);
  let derived: DerivedDeliveryFlags | undefined;
  if (ev.eventType === "delivery") derived = applyDelivery(ctx, next, ev);
  else applyEventInPlace(ctx, next, ev);
  next.lastSequence = ev.sequence;
  return { state: next, derived };
}

/** Resolves undo / correction events into the ordered list of effective events. */
export function effectiveEvents(events: ScoringEvent[]): ScoringEvent[] {
  const eff: ScoringEvent[] = [];
  for (const ev of events) {
    if (ev.eventType === "undo") {
      const i = eff.findIndex((e) => e.eventId === ev.targetEventId);
      if (i < 0) fail("UNDO_TARGET", "That event is not part of the live score (it may already be undone).");
      eff.splice(i, 1);
    } else if (ev.eventType === "correction") {
      const i = eff.findIndex((e) => e.eventId === ev.targetEventId);
      if (i < 0) fail("CORRECTION_TARGET", "That event is not part of the live score.");
      if (eff[i].eventType !== "delivery") fail("CORRECTION_TARGET", "Only deliveries can be corrected.");
      const orig = eff[i];
      const replaced: DeliveryEvent = {
        eventType: "delivery",
        eventId: (ev as CorrectionEvent).eventId,
        matchId: orig.matchId,
        sequence: orig.sequence,
        createdAt: orig.createdAt,
        createdBy: orig.createdBy,
        idempotencyKey: orig.idempotencyKey,
        delivery: (ev as CorrectionEvent).replacement,
      };
      eff[i] = replaced;
    } else eff.push(ev);
  }
  return eff;
}

export function replay(ctx: MatchContext, events: ScoringEvent[]): MatchState {
  let state = emptyMatchState(ctx);
  for (const ev of effectiveEvents(events)) state = applyEvent(ctx, state, ev).state;
  state.lastSequence = events.length ? events[events.length - 1].sequence : 0;
  return state;
}

/* ------------------------------------------------------------------ *
 * Result and progress
 * ------------------------------------------------------------------ */

export function computeProposedResult(ctx: MatchContext, state: MatchState): ProposedResult | null {
  const { rules } = ctx;
  const name = (id: string) => ctx.teamNames?.[id] ?? id;
  const regular = state.innings.filter((i) => i.kind === "regular");
  if (regular.length < 2 || regular.some((i) => i.status !== "completed")) return null;
  const [r1, r2] = regular;
  const base = { requiresCase: null, decidedBySuperOver: null, bonusPointsTo: null } as const;

  const withBonus = (res: ProposedResult): ProposedResult => {
    if (!rules.bonus.enabled || res.type !== "win" || !res.winnerTeamId) return res;
    const chase = res.marginType === "wickets" && rules.bonus.minBallsRemaining !== null && (res.ballsRemaining ?? 0) >= rules.bonus.minBallsRemaining;
    const defend = res.marginType === "runs" && rules.bonus.minRunMargin !== null && (res.margin ?? 0) >= rules.bonus.minRunMargin;
    return chase || defend ? { ...res, bonusPointsTo: res.winnerTeamId } : res;
  };

  if (r2.runs > r1.runs) {
    const wk = r2.wicketsLimit - r2.wickets;
    const left = Math.max(0, r2.oversLimit * 6 - r2.legalBalls);
    return withBonus({
      type: "win",
      winnerTeamId: r2.battingTeamId,
      marginType: "wickets",
      margin: wk,
      ballsRemaining: left,
      summary: `${name(r2.battingTeamId)} won by ${wk} wicket${wk === 1 ? "" : "s"} (${left} ball${left === 1 ? "" : "s"} remaining)`,
      ...base,
    });
  }
  if (r2.runs < r1.runs) {
    const m = r1.runs - r2.runs;
    return withBonus({
      type: "win",
      winnerTeamId: r1.battingTeamId,
      marginType: "runs",
      margin: m,
      ballsRemaining: null,
      summary: `${name(r1.battingTeamId)} won by ${m} run${m === 1 ? "" : "s"}`,
      ...base,
    });
  }
  // Scores level.
  const supers = state.innings.filter((i) => i.kind === "super_over");
  if (rules.tiePolicy === "super_over") {
    for (let k = 0; k + 1 < supers.length + 1 && k * 2 < supers.length; k++) {
      const a = supers[k * 2];
      const b = supers[k * 2 + 1];
      if (!a || !b) return null; // super over still to be played
      if (a.status !== "completed" || b.status !== "completed") return null;
      if (a.runs !== b.runs) {
        const winner = a.runs > b.runs ? a : b;
        return {
          type: "win",
          winnerTeamId: winner.battingTeamId,
          marginType: null,
          margin: null,
          ballsRemaining: null,
          summary: `Scores level - ${name(winner.battingTeamId)} won the super over (${Math.max(a.runs, b.runs)}-${Math.min(a.runs, b.runs)})`,
          requiresCase: null,
          decidedBySuperOver: k + 1,
          bonusPointsTo: null,
        };
      }
    }
    if (nextInningsSpec(ctx, state)) return null; // another super over is due
    if (rules.afterSuperOverTied === "committee")
      return { type: "tie", winnerTeamId: null, marginType: null, margin: null, ballsRemaining: null, summary: "Tied after the super over - committee decision required", requiresCase: { caseType: "tie_procedure", reason: "Match and super over(s) tied; the rules send this to the committee." }, decidedBySuperOver: null, bonusPointsTo: null };
    return { type: "tie", winnerTeamId: null, marginType: null, margin: null, ballsRemaining: null, summary: "Match tied (super over also level)", ...base };
  }
  if (rules.tiePolicy === "committee")
    return { type: "tie", winnerTeamId: null, marginType: null, margin: null, ballsRemaining: null, summary: "Match tied - committee decision required", requiresCase: { caseType: "tie_procedure", reason: "Scores level; the rules send ties to the committee." }, decidedBySuperOver: null, bonusPointsTo: null };
  return { type: "tie", winnerTeamId: null, marginType: null, margin: null, ballsRemaining: null, summary: "Match tied", ...base };
}

export function matchProgress(ctx: MatchContext, state: MatchState): MatchProgress {
  const last = state.innings[state.innings.length - 1];
  const setupOk = !!ctx.toss && (ctx.xi[ctx.teamAId]?.length ?? 0) >= 2 && (ctx.xi[ctx.teamBId]?.length ?? 0) >= 2;
  if (!last) return { phase: setupOk ? "awaiting_innings_start" : "needs_toss", nextSpec: setupOk ? nextInningsSpec(ctx, state) : null, proposed: null };
  if (last.status === "in_progress") return { phase: "in_progress", nextSpec: null, proposed: null };
  const spec = nextInningsSpec(ctx, state);
  if (spec) return { phase: "innings_break", nextSpec: spec, proposed: null };
  return { phase: "ready_to_complete", nextSpec: null, proposed: computeProposedResult(ctx, state) };
}
