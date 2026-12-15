import type { DismissalType, Ruleset } from "./rules";

export type ExtraType = "wide" | "no_ball" | "bye" | "leg_bye";
export type InningsKind = "regular" | "super_over";
export type InningsEndReason = "all_out" | "overs_complete" | "target_reached" | "manual";

/** What the scorer sends for one ball. All derived flags are computed by the engine. */
export interface DeliveryInput {
  /** Required when a new over starts (or at the first ball). */
  bowlerId?: string;
  /** Runs off the bat. For a run out this is the runs completed before the dismissal. */
  batterRuns: number;
  /** The scoring shot went to the boundary (no running). Applies to batter runs or to byes/wides. */
  boundary: boolean;
  extra: ExtraType | null;
  /** wide: runs run in addition to the wide penalty. bye/leg_bye: runs. no_ball: byes/leg-byes off the no-ball. */
  extraRuns: number;
  /** Only for extra = no_ball with extraRuns > 0. */
  noBallExtraKind?: "bye" | "leg_bye";
  wicket?: {
    type: DismissalType;
    dismissedBatterId: string;
    incomingBatterId?: string;
    fielderId?: string;
  };
  notes?: string;
}

export interface EventBase {
  eventId: string;
  matchId: string;
  sequence: number;
  createdAt: string;
  createdBy: string;
  idempotencyKey: string;
}

export interface InningsStartEvent extends EventBase {
  eventType: "innings_start";
  strikerId: string;
  nonStrikerId: string;
  bowlerId: string;
}
export interface DeliveryEvent extends EventBase {
  eventType: "delivery";
  delivery: DeliveryInput;
  /** Server-derived audit copy (not trusted on replay). */
  derived?: DerivedDeliveryFlags;
}
export interface PenaltyEvent extends EventBase {
  eventType: "penalty";
  runs: number;
  reason: string;
}
export interface RetireEvent extends EventBase {
  eventType: "retire";
  batterId: string;
  kind: "hurt" | "out";
  incomingBatterId?: string;
}
export interface InningsEndEvent extends EventBase {
  eventType: "innings_end";
  reason: string;
}
export interface UndoEvent extends EventBase {
  eventType: "undo";
  targetEventId: string;
  reason: string;
}
export interface CorrectionEvent extends EventBase {
  eventType: "correction";
  targetEventId: string;
  reason: string;
  /** Replaces the target in place. Only deliveries can be corrected. */
  replacement: DeliveryInput;
  approvedBy: string;
}
export type ScoringEvent =
  | InningsStartEvent
  | DeliveryEvent
  | PenaltyEvent
  | RetireEvent
  | InningsEndEvent
  | UndoEvent
  | CorrectionEvent;
export type EventType = ScoringEvent["eventType"];

export interface DerivedDeliveryFlags {
  isLegalBall: boolean;
  countsAsBallFaced: boolean;
  countsAsBowlerRuns: number;
  countsAsBowlerWicket: boolean;
  teamRuns: number;
  overEnded: boolean;
}

/* ---------------- Derived state ---------------- */

export interface BatterStat {
  playerId: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  status: "batting" | "out" | "retired_hurt";
  dismissal?: { type: DismissalType; bowlerId?: string; fielderId?: string };
}

export interface BowlerStat {
  playerId: string;
  legalBalls: number;
  runs: number;
  wickets: number;
  maidens: number;
  wides: number;
  noBalls: number;
}

export interface BallRecord {
  eventId: string;
  sequence: number;
  /** Over number (0-based) and ball number in the over the delivery belongs to. */
  over: number;
  legal: boolean;
  label: string;
  description: string;
  runs: number;
  wicket: boolean;
  boundary: boolean;
  bowlerId: string;
  strikerId: string;
}

export interface Extras {
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
  penalty: number;
}

export interface FallOfWicket {
  wicket: number;
  runs: number;
  legalBalls: number;
  batterId: string;
  kind: DismissalType;
}

export interface FieldingCredit {
  playerId: string;
  catches: number;
  stumpings: number;
  runOuts: number;
}

export interface InningsState {
  index: number;
  kind: InningsKind;
  battingTeamId: string;
  bowlingTeamId: string;
  oversLimit: number;
  wicketsLimit: number;
  target: number | null;
  status: "in_progress" | "completed";
  endReason?: InningsEndReason;
  endNote?: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  extras: Extras;
  strikerId: string | null;
  nonStrikerId: string | null;
  bowlerId: string | null;
  lastOverBowlerId: string | null;
  freeHit: boolean;
  currentOverRuns: number;
  battingOrder: string[];
  batters: Record<string, BatterStat>;
  bowlers: Record<string, BowlerStat>;
  fielding: Record<string, FieldingCredit>;
  fallOfWickets: FallOfWicket[];
  balls: BallRecord[];
}

export interface MatchState {
  matchId: string;
  innings: InningsState[];
  lastSequence: number;
}

/** Everything the engine needs to know about the match, besides the events. */
export interface MatchContext {
  matchId: string;
  teamAId: string;
  teamBId: string;
  /** Overs scheduled for this fixture (may differ from the rule default, e.g. a reduced match). */
  scheduledOvers: number;
  toss: { winnerTeamId: string; decision: "bat" | "bowl" } | null;
  xi: Record<string, string[]>;
  rules: Ruleset;
  /** Optional display names, used only to word result summaries. */
  teamNames?: Record<string, string>;
}

export interface InningsSpec {
  index: number;
  kind: InningsKind;
  battingTeamId: string;
  bowlingTeamId: string;
  oversLimit: number;
  wicketsLimit: number;
  target: number | null;
}

export type ResultType = "win" | "tie" | "no_result" | "abandoned" | "awarded_win" | "forfeit";

export interface ProposedResult {
  type: ResultType;
  winnerTeamId: string | null;
  /** "runs" when the defending side won, "wickets" when the chasing side won. */
  marginType: "runs" | "wickets" | null;
  margin: number | null;
  ballsRemaining: number | null;
  summary: string;
  /** Tie after the configured procedure: a committee case must decide. */
  requiresCase: null | { caseType: "tie_procedure"; reason: string };
  /** Which super over (1-based) decided the match, if any. */
  decidedBySuperOver: number | null;
  bonusPointsTo: string | null;
}

export type MatchPhase =
  | "needs_toss"
  | "awaiting_innings_start"
  | "in_progress"
  | "innings_break"
  | "ready_to_complete";

export interface MatchProgress {
  phase: MatchPhase;
  nextSpec: InningsSpec | null;
  proposed: ProposedResult | null;
}
