import { economy, oversDisplay, requiredRate, runRate, runsRequired, strikeRate } from "./calc";
import { matchProgress } from "./scoring";
import type { BallRecord, InningsState, MatchContext, MatchProgress, MatchState } from "./types";

/** Everything a spectator screen needs, derived from the state (never edited by clients). */
export interface LiveView {
  phase: MatchProgress["phase"];
  battingTeamId: string | null;
  bowlingTeamId: string | null;
  inningsIndex: number | null;
  inningsKind: "regular" | "super_over" | null;
  score: { runs: number; wickets: number; overs: string; legalBalls: number; oversLimit: number } | null;
  target: number | null;
  runsRequired: number | null;
  ballsRemaining: number | null;
  currentRunRate: number | null;
  requiredRunRate: number | null;
  striker: PlayerLine | null;
  nonStriker: PlayerLine | null;
  bowler: BowlerLine | null;
  freeHit: boolean;
  currentOver: BallRecord[];
  recent: BallRecord[];
  firstInningsSummary: { teamId: string; runs: number; wickets: number; overs: string } | null;
  inningsStatusText: string;
  needsNewBowler: boolean;
}
export interface PlayerLine {
  playerId: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number | null;
}
export interface BowlerLine {
  playerId: string;
  overs: string;
  runs: number;
  wickets: number;
  maidens: number;
  economy: number | null;
}

const line = (inn: InningsState, id: string | null): PlayerLine | null => {
  if (!id) return null;
  const b = inn.batters[id];
  if (!b) return null;
  return { playerId: id, runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes, strikeRate: strikeRate(b.runs, b.balls) };
};

export function buildLiveView(ctx: MatchContext, state: MatchState, recentCount = 6): LiveView {
  const progress = matchProgress(ctx, state);
  const inn = state.innings[state.innings.length - 1] ?? null;
  const regular = state.innings.filter((i) => i.kind === "regular");
  const first = regular[0];
  const base: LiveView = {
    phase: progress.phase,
    battingTeamId: inn?.battingTeamId ?? progress.nextSpec?.battingTeamId ?? null,
    bowlingTeamId: inn?.bowlingTeamId ?? progress.nextSpec?.bowlingTeamId ?? null,
    inningsIndex: inn?.index ?? null,
    inningsKind: inn?.kind ?? null,
    score: null,
    target: null,
    runsRequired: null,
    ballsRemaining: null,
    currentRunRate: null,
    requiredRunRate: null,
    striker: null,
    nonStriker: null,
    bowler: null,
    freeHit: false,
    currentOver: [],
    recent: [],
    firstInningsSummary: first && first.status === "completed" ? { teamId: first.battingTeamId, runs: first.runs, wickets: first.wickets, overs: oversDisplay(first.legalBalls) } : null,
    inningsStatusText: "",
    needsNewBowler: false,
  };
  if (!inn) {
    base.inningsStatusText = progress.phase === "needs_toss" ? "Waiting for toss and playing XI" : "Ready to start the first innings";
    return base;
  }
  const ballsLeft = Math.max(0, inn.oversLimit * 6 - inn.legalBalls);
  const completedOvers = Math.floor(inn.legalBalls / 6);
  const inOver = inn.legalBalls % 6 === 0 && inn.bowlerId === null ? [] : inn.balls.filter((b) => b.over === completedOvers);
  const bw = inn.bowlerId ? inn.bowlers[inn.bowlerId] : null;
  const req = runsRequired(inn.target, inn.runs);
  base.score = { runs: inn.runs, wickets: inn.wickets, overs: oversDisplay(inn.legalBalls), legalBalls: inn.legalBalls, oversLimit: inn.oversLimit };
  base.target = inn.target;
  base.runsRequired = req;
  base.ballsRemaining = ballsLeft;
  base.currentRunRate = runRate(inn.runs, inn.legalBalls);
  base.requiredRunRate = inn.target !== null && inn.status === "in_progress" ? requiredRate(req ?? 0, ballsLeft) : null;
  base.striker = inn.status === "in_progress" ? line(inn, inn.strikerId) : null;
  base.nonStriker = inn.status === "in_progress" ? line(inn, inn.nonStrikerId) : null;
  base.bowler = bw ? { playerId: bw.playerId, overs: oversDisplay(bw.legalBalls), runs: bw.runs, wickets: bw.wickets, maidens: bw.maidens, economy: economy(bw.runs, bw.legalBalls) } : null;
  base.freeHit = inn.freeHit && inn.status === "in_progress";
  base.currentOver = inn.status === "in_progress" ? inOver : [];
  base.recent = inn.balls.slice(-recentCount);
  base.needsNewBowler = inn.status === "in_progress" && inn.bowlerId === null && inn.legalBalls > 0;
  if (inn.status === "in_progress") {
    base.inningsStatusText = inn.target !== null ? `Need ${req} from ${ballsLeft} ball${ballsLeft === 1 ? "" : "s"}` : `${inn.kind === "super_over" ? "Super over" : "1st innings"} in progress`;
  } else {
    base.inningsStatusText =
      progress.phase === "innings_break"
        ? "Innings break"
        : progress.phase === "ready_to_complete"
          ? "Innings complete - result to be confirmed"
          : "Innings complete";
  }
  return base;
}
