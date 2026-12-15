import { professionalUnderarmBaseline, type Ruleset } from "@/lib/engine/rules";
import { applyEvent, emptyMatchState } from "@/lib/engine/scoring";
import type { DeliveryInput, MatchContext, MatchState, ScoringEvent } from "@/lib/engine/types";

export const A = "teamA";
export const B = "teamB";
export const xiA = ["a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8"];
export const xiB = ["b1", "b2", "b3", "b4", "b5", "b6", "b7", "b8"];

export function makeCtx(over: Partial<Ruleset> = {}, extra: Partial<MatchContext> = {}): MatchContext {
  const rules = { ...professionalUnderarmBaseline(), ...over };
  return {
    matchId: "m1",
    teamAId: A,
    teamBId: B,
    scheduledOvers: rules.oversPerInnings,
    toss: { winnerTeamId: A, decision: "bat" },
    xi: { [A]: xiA, [B]: xiB },
    rules,
    teamNames: { [A]: "Alpha", [B]: "Bravo" },
    ...extra,
  };
}

let seq = 0;
const base = () => {
  seq += 1;
  return { eventId: `e${seq}`, matchId: "m1", sequence: seq, createdAt: "2026-01-01T00:00:00.000Z", createdBy: "u1", idempotencyKey: `k${seq}` };
};
export const resetSeq = () => {
  seq = 0;
};

export const d = (p: Partial<DeliveryInput> = {}): DeliveryInput => ({ batterRuns: 0, boundary: false, extra: null, extraRuns: 0, ...p });

export const ev = {
  start: (strikerId: string, nonStrikerId: string, bowlerId: string): ScoringEvent => ({ ...base(), eventType: "innings_start", strikerId, nonStrikerId, bowlerId }),
  ball: (p: Partial<DeliveryInput> = {}): ScoringEvent => ({ ...base(), eventType: "delivery", delivery: d(p) }),
  penalty: (runs: number, reason = "slow over rate"): ScoringEvent => ({ ...base(), eventType: "penalty", runs, reason }),
  end: (reason = "rain"): ScoringEvent => ({ ...base(), eventType: "innings_end", reason }),
  undo: (targetEventId: string, reason = "mis-tap"): ScoringEvent => ({ ...base(), eventType: "undo", targetEventId, reason }),
  retire: (batterId: string, kind: "hurt" | "out", incomingBatterId?: string): ScoringEvent => ({ ...base(), eventType: "retire", batterId, kind, incomingBatterId }),
};

/** Applies events one at a time through the incremental path. */
export function run(ctx: MatchContext, events: ScoringEvent[]): MatchState {
  let s = emptyMatchState(ctx);
  for (const e of events) s = applyEvent(ctx, s, e).state;
  return s;
}

/** Plays `n` legal dot balls, rotating bowlers each over from `bowlers`. */
export function dots(n: number, bowlers: string[], startOver = 0): ScoringEvent[] {
  const out: ScoringEvent[] = [];
  for (let i = 0; i < n; i++) {
    const over = startOver + Math.floor(i / 6);
    out.push(ev.ball(i % 6 === 0 && (over > 0 || startOver > 0) ? { bowlerId: bowlers[over % bowlers.length] } : {}));
  }
  return out;
}
