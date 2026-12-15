import type { OutcomeEffect, RuleCategory, Ruleset } from "../../lib/engine/rules";

/** Plain-language labels shared by the rulebook editor, the committee case screens and the audit log. */

export const CATEGORY_LABEL: Record<RuleCategory, string> = {
  match_format: "Match format",
  scoring_extras: "Scoring and extras",
  dismissals: "Dismissals",
  eligibility_substitutions: "Eligibility and substitutions",
  points_standings: "Points and standings",
  tie_breaks: "Tie-breaks",
  weather_abandonment: "Weather, abandonment and tied matches",
  forfeits_discipline: "Forfeits and discipline",
  disputes_protests: "Disputes and protests",
  awards: "Awards and statistics",
};

export const CATEGORY_HINT: Record<RuleCategory, string> = {
  match_format: "How long a match is and how bowlers are used.",
  scoring_extras: "Wides, no-balls, boundaries and who faces the next ball.",
  dismissals: "Which ways of getting out are allowed and who gets the credit.",
  eligibility_substitutions: "Squad size, players per side and substitutes.",
  points_standings: "Points for a win, bonus points and net run rate.",
  tie_breaks: "How teams on the same points are separated.",
  weather_abandonment: "What happens to a tied or interrupted match.",
  forfeits_discipline: "Points when a team forfeits.",
  disputes_protests: "What the committee may decide and how far it can go.",
  awards: "Minimum balls for strike-rate and economy awards, and Player of the Match.",
};

export const humanize = (s: string) => {
  const t = s.replaceAll("_", " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
};

export const DISMISSAL_LABEL: Record<string, string> = {
  bowled: "Bowled",
  caught: "Caught",
  run_out: "Run out",
  stumped: "Stumped",
  hit_wicket: "Hit wicket",
  retired_hurt: "Retired hurt",
  retired_out: "Retired out",
  obstructing_field: "Obstructing the field",
  other: "Other",
};

export const TIE_BREAK_LABEL: Record<string, string> = {
  points: "Points",
  nrr: "Net run rate",
  wins: "Most wins",
  head_to_head: "Head-to-head result",
  runs_scored: "Most runs scored",
  fewest_losses: "Fewest losses",
  fewest_runs_conceded: "Fewest runs conceded",
};

export const CASE_TYPE_LABEL: Record<string, string> = {
  protest: "Protest",
  score_correction: "Score correction",
  abandonment: "Abandoned or interrupted match",
  forfeit: "Forfeit or awarded win",
  tie_procedure: "Tied match procedure",
  penalty: "Points penalty or award",
  eligibility: "Player eligibility",
  other: "Other",
};

export const RESULT_TYPE_LABEL: Record<string, string> = {
  tie: "a tie",
  no_result: "no result",
  abandoned: "abandoned",
  awarded_win: "an awarded win",
  forfeit: "a forfeit",
};

export function describeEffect(effect: OutcomeEffect, maxAdjustment?: number): string {
  switch (effect.kind) {
    case "none":
      return "The calculated result stands - nothing changes.";
    case "set_result":
      return `Sets the official result to ${RESULT_TYPE_LABEL[effect.resultType] ?? effect.resultType}.`;
    case "points_adjustment":
      return maxAdjustment === undefined ? "Adds or deducts table points for one team." : `Adds or deducts table points for one team (up to ${maxAdjustment}).`;
    case "authorize_correction":
      return "Lets the organizer make an audited correction to the score record.";
  }
}

/** Where each Ruleset field lives in the editor, so an issue can open the right section. */
export const FIELD_INFO: Record<string, { label: string; group: RuleCategory | "custom" }> = {
  format: { label: "Tournament format", group: "match_format" },
  oversPerInnings: { label: "Overs per innings", group: "match_format" },
  maxOversPerBowler: { label: "Maximum overs per bowler", group: "match_format" },
  consecutiveOversByBowler: { label: "Consecutive overs by one bowler", group: "match_format" },
  wicketsToEndInnings: { label: "Wickets that end an innings", group: "match_format" },
  squadMax: { label: "Maximum squad size", group: "eligibility_substitutions" },
  playingXI: { label: "Players per side", group: "eligibility_substitutions" },
  substitutePolicy: { label: "Substitutes", group: "eligibility_substitutions" },
  wideRuns: { label: "Runs for a wide", group: "scoring_extras" },
  noBallRuns: { label: "Runs for a no-ball", group: "scoring_extras" },
  wideIsLegalBall: { label: "A wide counts as a ball", group: "scoring_extras" },
  noBallIsLegalBall: { label: "A no-ball counts as a ball", group: "scoring_extras" },
  noBallCountsAsBallFaced: { label: "A no-ball counts as a ball faced", group: "scoring_extras" },
  freeHitAfterNoBall: { label: "Free hit after a no-ball", group: "scoring_extras" },
  boundaryValues: { label: "Boundary values", group: "scoring_extras" },
  overEndSwitch: { label: "Batters change ends after an over", group: "scoring_extras" },
  newBatterPosition: { label: "Where a new batter stands", group: "scoring_extras" },
  runsCountOnCatch: { label: "Runs count when a catch is taken", group: "scoring_extras" },
  enabledDismissals: { label: "Allowed dismissals", group: "dismissals" },
  bowlerCreditDismissals: { label: "Dismissals credited to the bowler", group: "dismissals" },
  dismissalsOnWide: { label: "Dismissals allowed off a wide", group: "dismissals" },
  dismissalsOnNoBall: { label: "Dismissals allowed off a no-ball", group: "dismissals" },
  pointsWin: { label: "Points for a win", group: "points_standings" },
  pointsTie: { label: "Points for a tie", group: "points_standings" },
  pointsNoResult: { label: "Points for a no result", group: "points_standings" },
  pointsLoss: { label: "Points for a loss", group: "points_standings" },
  bonus: { label: "Bonus points", group: "points_standings" },
  nrr: { label: "Net run rate method", group: "points_standings" },
  tieBreakOrder: { label: "Tie-break order", group: "tie_breaks" },
  tiePolicy: { label: "When a match is tied", group: "weather_abandonment" },
  superOverOvers: { label: "Overs in a super over", group: "weather_abandonment" },
  superOverWickets: { label: "Wickets in a super over", group: "weather_abandonment" },
  superOverLimit: { label: "Maximum super overs", group: "weather_abandonment" },
  afterSuperOverTied: { label: "If the super over is also tied", group: "weather_abandonment" },
  forfeitWinnerPoints: { label: "Points to the team that gets a forfeit win", group: "forfeits_discipline" },
  forfeitLoserPenalty: { label: "Points deducted from a forfeiting team", group: "forfeits_discipline" },
  forfeitCountsAsPlayed: { label: "A forfeit counts as a played match", group: "forfeits_discipline" },
  decisionCatalog: { label: "Committee decision list", group: "disputes_protests" },
  appealsEnabled: { label: "Appeals", group: "disputes_protests" },
  maxPointsAdjustment: { label: "Largest points adjustment", group: "disputes_protests" },
  minBallsForStrikeRate: { label: "Minimum balls faced for the strike-rate award", group: "awards" },
  minBallsForEconomy: { label: "Minimum balls bowled for the economy award", group: "awards" },
  includeSuperOverInStats: { label: "Super overs count in statistics", group: "awards" },
  maidensEnabled: { label: "Count maiden overs", group: "awards" },
  potm: { label: "Player of the Match formula", group: "awards" },
  customRules: { label: "Custom rules", group: "custom" },
};

export const fieldLabel = (field: string | undefined): string => {
  if (!field) return "Rulebook";
  const top = field.split(".")[0];
  return FIELD_INFO[top]?.label ?? humanize(top.replace(/([A-Z])/g, " $1").toLowerCase());
};

/* ---- comparing two rulebooks ------------------------------------------------ */

const showValue = (v: unknown): string => {
  if (v === null || v === undefined) return "none / automatic";
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (Array.isArray(v)) return v.length ? v.map((x) => (typeof x === "string" ? humanize(x).toLowerCase() : String(x))).join(", ") : "none";
  return String(v);
};

export interface RuleChange {
  label: string;
  from: string;
  to: string;
}

export function diffRulesets(before: Ruleset | null, after: Ruleset): RuleChange[] {
  if (!before) return [];
  const out: RuleChange[] = [];
  const a = before as unknown as Record<string, unknown>;
  const b = after as unknown as Record<string, unknown>;
  for (const k of Object.keys(b)) {
    if (k === "schemaVersion" || k === "baseline" || k === "baselineNote") continue;
    const x = a[k];
    const y = b[k];
    if (JSON.stringify(x) === JSON.stringify(y)) continue;
    const label = fieldLabel(k);
    if (k === "decisionCatalog") out.push({ label, from: "earlier list", to: "changed - see the full rulebook below" });
    else if (k === "customRules") out.push({ label, from: `${Array.isArray(x) ? x.length : 0} rule(s)`, to: `${Array.isArray(y) ? y.length : 0} rule(s)` });
    else if (y && typeof y === "object" && !Array.isArray(y)) {
      const xo = (x ?? {}) as Record<string, unknown>;
      const yo = y as Record<string, unknown>;
      for (const sub of Object.keys(yo)) if (JSON.stringify(xo[sub]) !== JSON.stringify(yo[sub])) out.push({ label: `${label}: ${humanize(sub.replace(/([A-Z])/g, " $1").toLowerCase()).toLowerCase()}`, from: showValue(xo[sub]), to: showValue(yo[sub]) });
    } else out.push({ label, from: showValue(x), to: showValue(y) });
  }
  return out;
}

export const newRuleId = () => `r${Math.random().toString(36).slice(2, 9)}`;
