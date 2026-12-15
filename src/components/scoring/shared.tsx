import { useCallback, useRef, type ReactNode } from "react";
import type { MatchDoc, Team } from "../../lib/domain";
import type { DismissalType, Ruleset } from "../../lib/engine/rules";
import type { DeliveryInput, ExtraType, InningsState, MatchProgress, MatchState } from "../../lib/engine/types";
import type { LiveView } from "../../lib/engine/view";
import { Icon } from "../ui";

/* ------------------------------------------------------------------ *
 * Types shared by the scoring console components
 * ------------------------------------------------------------------ */

/** Response of GET /api/matches/:id/manage. */
export interface ManageData {
  match: MatchDoc;
  tournament: { id: string; name: string; status: string; timezone: string };
  teams: Team[];
  rules: Ruleset;
  rulesSummary: { title: string; items: string[] }[];
  snapshot: { version: number; state: MatchState; view: LiveView | null; updatedAt: string | null };
  progress: MatchProgress;
  permissions: { canScore: boolean; isOrganizer: boolean };
}

/** Response of POST /api/matches/:id/events (and the undo shortcut). */
export interface AppendResult {
  duplicate: boolean;
  version: number;
  view: LiveView;
  progress: MatchProgress;
  sequence: number;
  eventId?: string;
}

export type EventPayload =
  | { eventType: "innings_start"; strikerId: string; nonStrikerId: string; bowlerId: string }
  | { eventType: "delivery"; delivery: DeliveryInput }
  | { eventType: "penalty"; runs: number; reason: string }
  | { eventType: "retire"; batterId: string; kind: "hurt" | "out"; incomingBatterId?: string }
  | { eventType: "innings_end"; reason: string }
  | { eventType: "undo"; targetEventId: string; reason: string }
  | { eventType: "correction"; targetEventId: string; reason: string; replacement: DeliveryInput };

export interface ActRequest {
  event: EventPayload;
  /** Short plain-language name of what is being saved (used when announcing the result). */
  label: string;
  /** `data-pad` key of the control that should get focus again once the score has refreshed. */
  focusKey?: string;
  overrideReason?: string;
}
export type ActResult = { ok: true } | { ok: false; retryable: boolean; message: string };
/** Sends one scoring action. Handles saving state, idempotency keys, retry and stale-version recovery. */
export type Act = (req: ActRequest) => Promise<ActResult>;

export type Names = (id: string | null | undefined) => string;

/** Keeps an event handler's identity stable so Dialog does not re-focus on every render. */
export function useStableCallback<A extends unknown[], R>(fn: (...a: A) => R): (...a: A) => R {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback((...a: A) => ref.current(...a), []);
}

export const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const scoreText = (v: LiveView | null) => (v?.score ? `${v.score.runs} for ${v.score.wickets} after ${v.score.overs} overs` : "");

/* ------------------------------------------------------------------ *
 * Choice buttons (single select, text + tick so selection is never colour alone)
 * ------------------------------------------------------------------ */

export interface ChoiceItem {
  value: string;
  label: ReactNode;
  hint?: string;
  disabled?: boolean;
}
export function ChoiceGroup({ legend, items, value, onChange, hint, wide }: { legend: ReactNode; items: ChoiceItem[]; value: string; onChange: (v: string) => void; hint?: ReactNode; wide?: boolean }) {
  return (
    <fieldset className="choice-set">
      <legend>{legend}</legend>
      {hint && <p className="hint choice-set__hint">{hint}</p>}
      <div className={`choice-grid${wide ? " choice-grid--wide" : ""}`}>
        {items.map((it) => {
          const on = value === it.value;
          return (
            <button key={it.value} type="button" className="choice" aria-pressed={on} disabled={it.disabled} onClick={() => onChange(it.value)}>
              <span className="choice__label">
                {on && <Icon name="check" />}
                {it.label}
              </span>
              {it.hint && <span className="choice__hint">{it.hint}</span>}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/* ------------------------------------------------------------------ *
 * The situation a ball is scored in (live: current innings; correction: innings just before that ball)
 * ------------------------------------------------------------------ */

export interface Situation {
  rules: Ruleset;
  inn: InningsState;
  battingXI: string[];
  bowlingXI: string[];
}

export function liveSituation(d: ManageData): Situation | null {
  const innings = d.snapshot.state.innings;
  const inn = innings[innings.length - 1];
  if (!inn || inn.status !== "in_progress") return null;
  return { rules: d.rules, inn, battingXI: d.match.xi[inn.battingTeamId] ?? [], bowlingXI: d.match.xi[inn.bowlingTeamId] ?? [] };
}

export const incomingCandidates = (sit: Situation) => sit.battingXI.filter((id) => !sit.inn.batters[id]);

export interface BowlerOption {
  id: string;
  balls: number;
  reason: string | null;
}
/** Who may bowl the next over, and why anyone cannot. */
export function bowlerOptions(sit: Situation): BowlerOption[] {
  const { rules, inn } = sit;
  const cap = inn.kind === "super_over" ? null : rules.maxOversPerBowler;
  return sit.bowlingXI.map((id) => {
    const balls = inn.bowlers[id]?.legalBalls ?? 0;
    let reason: string | null = null;
    if (!rules.consecutiveOversByBowler && inn.lastOverBowlerId === id) reason = "Bowled the last over - not allowed twice in a row";
    else if (cap !== null && balls + 1 > cap * 6) reason = `Already bowled the maximum of ${plural(cap, "over")}`;
    return { id, balls, reason };
  });
}
export const oversOf = (balls: number) => `${Math.floor(balls / 6)}.${balls % 6}`;

/* ------------------------------------------------------------------ *
 * Dismissals
 * ------------------------------------------------------------------ */

export const BOWLER_ONLY: DismissalType[] = ["bowled", "caught", "stumped", "hit_wicket"];
const DISMISSAL_LABEL: Record<string, string> = { hit_wicket: "Hit wicket", run_out: "Run out", obstructing_field: "Obstructing the field", other: "Other dismissal" };
export const dismissalLabel = (t: string) => DISMISSAL_LABEL[t] ?? cap(t.replaceAll("_", " "));

export interface DismissalOption {
  type: DismissalType;
  label: string;
  disabledReason: string | null;
}
export function dismissalOptions(rules: Ruleset, inn: InningsState, extra: ExtraType | null): DismissalOption[] {
  return rules.enabledDismissals
    .filter((t) => t !== "retired_hurt" && t !== "retired_out")
    .map((type) => {
      let reason: string | null = null;
      if (extra === "wide" && !rules.dismissalsOnWide.includes(type)) reason = "Not allowed off a wide";
      else if (extra === "no_ball" && !rules.dismissalsOnNoBall.includes(type)) reason = "Not allowed off a no-ball";
      else if (inn.freeHit && !["run_out", "obstructing_field"].includes(type)) reason = "Free hit: only run out is possible";
      else if (type === "caught" && extra && extra !== "no_ball") reason = "No catch off a wide, bye or leg-bye";
      else if (type === "stumped" && extra && extra !== "wide") reason = "Stumping only off a normal ball or a wide";
      return { type, label: dismissalLabel(type), disabledReason: reason };
    });
}

/* ------------------------------------------------------------------ *
 * A ball being entered (editable draft -> DeliveryInput)
 * ------------------------------------------------------------------ */

export interface Draft {
  extra: ExtraType | null;
  /** The one "runs" figure for this ball: off the bat, wide extras, byes/leg-byes, or runs completed on a run out. */
  runs: number;
  boundary: boolean;
  /** Only for no-balls with runs: where they came from. */
  nbKind: "bat" | "bye" | "leg_bye";
  hasWicket: boolean;
  wType: DismissalType | "";
  wBatter: string;
  wFielder: string;
  wIncoming: string;
}
export const emptyDraft = (extra: ExtraType | null = null, hasWicket = false): Draft => ({ extra, runs: 0, boundary: false, nbKind: "bat", hasWicket, wType: "", wBatter: "", wFielder: "", wIncoming: "" });

export function draftFromDelivery(d: DeliveryInput): Draft {
  const nbExtra = d.extra === "no_ball" && d.extraRuns > 0;
  const runs = d.extra === null ? d.batterRuns : d.extra === "no_ball" ? (nbExtra ? d.extraRuns : d.batterRuns) : d.extraRuns;
  return {
    extra: d.extra,
    runs,
    boundary: d.boundary,
    nbKind: nbExtra ? (d.noBallExtraKind ?? "bye") : "bat",
    hasWicket: !!d.wicket,
    wType: d.wicket?.type ?? "",
    wBatter: d.wicket?.dismissedBatterId ?? "",
    wFielder: d.wicket?.fielderId ?? "",
    wIncoming: d.wicket?.incomingBatterId ?? "",
  };
}

export function toDelivery(d: Draft, bowlerId?: string): DeliveryInput {
  const out: DeliveryInput = { batterRuns: 0, boundary: d.boundary && d.runs > 0 && !d.hasWicket, extra: d.extra, extraRuns: 0 };
  if (d.extra === null) out.batterRuns = d.runs;
  else if (d.extra === "no_ball") {
    if (d.nbKind === "bat") out.batterRuns = d.runs;
    else if (d.runs > 0) {
      out.extraRuns = d.runs;
      out.noBallExtraKind = d.nbKind;
    }
  } else out.extraRuns = d.runs;
  if (d.hasWicket && d.wType) {
    out.wicket = { type: d.wType, dismissedBatterId: d.wBatter };
    if (d.wFielder) out.wicket.fielderId = d.wFielder;
    if (d.wIncoming) out.wicket.incomingBatterId = d.wIncoming;
  }
  if (bowlerId) out.bowlerId = bowlerId;
  return out;
}

/** Runs the team score goes up by for this ball (mirrors the engine). */
export function teamRunsOf(d: Draft, rules: Ruleset): number {
  if (d.extra === "wide") return rules.wideRuns + d.runs;
  if (d.extra === "no_ball") return rules.noBallRuns + d.runs;
  return d.runs;
}

export function endsInnings(d: Draft, sit: Situation): boolean {
  const { inn, rules } = sit;
  if (d.hasWicket && inn.wickets + 1 >= inn.wicketsLimit) return true;
  return inn.target !== null && inn.runs + teamRunsOf(d, rules) >= inn.target;
}

export const runsAllowedWithWicket = (d: Draft, rules: Ruleset) => !d.wType || !BOWLER_ONLY.includes(d.wType) || (d.wType === "caught" && rules.runsCountOnCatch);

/** Problem with the "what happened" step, or null. */
export function validateBall(d: Draft): string | null {
  if ((d.extra === "bye" || d.extra === "leg_bye") && d.runs < 1 && !d.hasWicket) return "Choose how many runs were run.";
  return null;
}

/** First problem that stops the ball being saved, or null. */
export function validateDraft(d: Draft, sit: Situation): string | null {
  const ball = validateBall(d);
  if (ball) return ball;
  if (!d.hasWicket) return null;
  const { rules, inn } = sit;
  if (!d.wType) return "Choose how the batter was out.";
  const opt = dismissalOptions(rules, inn, d.extra).find((o) => o.type === d.wType);
  if (!opt || opt.disabledReason) return `${dismissalLabel(d.wType)} is not possible here: ${opt?.disabledReason ?? "not allowed by the rules"}.`;
  if (!d.wBatter) return "Choose which batter is out.";
  if (BOWLER_ONLY.includes(d.wType) && d.wBatter !== inn.strikerId) return `${dismissalLabel(d.wType)} can only dismiss the batter on strike.`;
  if (!runsAllowedWithWicket(d, rules) && d.runs > 0) return `No runs can be completed on a ${dismissalLabel(d.wType).toLowerCase()} dismissal. Go back and set the runs to 0.`;
  if (!endsInnings(d, sit)) {
    if (!d.wIncoming) return incomingCandidates(sit).length ? "Choose the incoming batter." : "There is no batter left to come in. Check the playing XI.";
  }
  return null;
}

const EXTRA_LABEL: Record<ExtraType, string> = { wide: "Wide", no_ball: "No-ball", bye: "Bye", leg_bye: "Leg-bye" };
export const extraLabel = (e: ExtraType) => EXTRA_LABEL[e];

/** Plain-language lines for the review sheet. */
export function describeDraft(d: Draft, sit: Situation, names: Names, bowlerId?: string): string[] {
  const { rules } = sit;
  const lines: string[] = [];
  const r = (n: number) => plural(n, "run");
  if (d.extra === "wide") lines.push(`Wide: ${r(rules.wideRuns)} automatically${d.runs ? `, plus ${r(d.runs)} run${d.boundary ? " (boundary)" : ""}` : ""}.`);
  else if (d.extra === "no_ball") {
    const src = d.nbKind === "bat" ? "off the bat" : d.nbKind === "bye" ? "byes" : "leg-byes";
    lines.push(`No-ball: ${r(rules.noBallRuns)} automatically${d.runs ? `, plus ${r(d.runs)} ${src}${d.boundary ? " (boundary)" : ""}` : ""}.`);
  } else if (d.extra) lines.push(`${extraLabel(d.extra)}: ${r(d.runs)}${d.boundary ? " (boundary)" : ""}.`);
  else if (!d.hasWicket) lines.push(`${r(d.runs)} off the bat${d.boundary ? " (boundary)" : ""}.`);
  if (d.hasWicket && d.wType) {
    lines.push(`Wicket: ${dismissalLabel(d.wType)} - ${names(d.wBatter)} is out.`);
    if (d.extra === null) lines.push(`Runs completed before the dismissal: ${d.runs}.`);
    if (d.wFielder) lines.push(`Fielder: ${names(d.wFielder)}.`);
    else if (["caught", "stumped", "run_out"].includes(d.wType)) lines.push("No fielder chosen, so no catch, stumping or run-out credit will be recorded.");
    if (endsInnings(d, sit)) lines.push("This ends the innings, so no new batter is needed.");
    else if (d.wIncoming) lines.push(`Incoming batter: ${names(d.wIncoming)}.`);
  }
  lines.push(`The team score goes up by ${r(teamRunsOf(d, rules))}.`);
  if (bowlerId) lines.push(`Bowler for this over: ${names(bowlerId)}.`);
  return lines;
}

/** One-line description of an event for the undo / correction lists. */
export function ballPosition(inn: InningsState, eventId: string): string | null {
  const rec = inn.balls.find((b) => b.eventId === eventId);
  if (!rec) return null;
  const pos = inn.balls.filter((b) => b.over === rec.over && b.sequence <= rec.sequence).length;
  return `Over ${rec.over + 1}, ball ${pos}`;
}
