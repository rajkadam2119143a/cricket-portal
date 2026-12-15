import { z } from "zod";

/* ------------------------------------------------------------------ *
 * Rulebook schema. Everything the scoring / standings / award engines
 * need is read from an approved Ruleset - nothing is hard-coded as a
 * universal underarm rule. The "Professional Underarm" values below are
 * a configurable starting point, not an official standard.
 * ------------------------------------------------------------------ */

export const DISMISSALS = [
  "bowled",
  "caught",
  "run_out",
  "stumped",
  "hit_wicket",
  "retired_hurt",
  "retired_out",
  "obstructing_field",
  "other",
] as const;
export type DismissalType = (typeof DISMISSALS)[number];
export const DismissalSchema = z.enum(DISMISSALS);

export const TIE_BREAK_KEYS = [
  "points",
  "nrr",
  "wins",
  "head_to_head",
  "runs_scored",
  "fewest_losses",
  "fewest_runs_conceded",
] as const;
export type TieBreakKey = (typeof TIE_BREAK_KEYS)[number];

export const RULE_CATEGORIES = [
  "match_format",
  "scoring_extras",
  "dismissals",
  "eligibility_substitutions",
  "points_standings",
  "tie_breaks",
  "weather_abandonment",
  "forfeits_discipline",
  "disputes_protests",
  "awards",
] as const;
export type RuleCategory = (typeof RULE_CATEGORIES)[number];

export const CASE_TYPES = [
  "protest",
  "score_correction",
  "abandonment",
  "forfeit",
  "tie_procedure",
  "penalty",
  "eligibility",
  "other",
] as const;
export type CaseType = (typeof CASE_TYPES)[number];

/** What an approved outcome is allowed to do. The committee can only choose from these. */
export const OutcomeEffectSchema = z.discriminatedUnion("kind", [
  /** Upholds the calculated result (e.g. protest rejected). No change. */
  z.object({ kind: z.literal("none") }),
  /** Result category. `winner: 'beneficiary'` means the proposal names one of the two teams. */
  z.object({
    kind: z.literal("set_result"),
    resultType: z.enum(["tie", "no_result", "abandoned", "awarded_win", "forfeit"]),
  }),
  /** Deducts / awards points to one of the two teams, bounded by `maxPointsAdjustment`. */
  z.object({ kind: z.literal("points_adjustment") }),
  /** Lets the organizer apply an audited correction to the ball-by-ball record. Invents nothing. */
  z.object({ kind: z.literal("authorize_correction") }),
]);
export type OutcomeEffect = z.infer<typeof OutcomeEffectSchema>;

export const DecisionOutcomeSchema = z.object({
  id: z.string().min(1).max(60),
  label: z.string().min(1).max(120),
  effect: OutcomeEffectSchema,
  /** The proposal must name a team (awarded win / forfeit / points adjustment). */
  needsTeam: z.boolean().default(false),
});
export type DecisionOutcome = z.infer<typeof DecisionOutcomeSchema>;

export const DecisionCatalogEntrySchema = z.object({
  caseType: z.enum(CASE_TYPES),
  label: z.string().min(1).max(120),
  ruleRef: z.string().min(1).max(200),
  outcomes: z.array(DecisionOutcomeSchema).min(1),
});
export type DecisionCatalogEntry = z.infer<typeof DecisionCatalogEntrySchema>;

export const DEFAULT_DECISION_CATALOG: DecisionCatalogEntry[] = [
  {
    caseType: "protest",
    label: "Protest",
    ruleRef: "Disputes & protests",
    outcomes: [
      { id: "protest_rejected", label: "Protest rejected - calculated result stands", effect: { kind: "none" }, needsTeam: false },
      { id: "protest_upheld_correction", label: "Protest upheld - allow an audited score correction", effect: { kind: "authorize_correction" }, needsTeam: false },
      { id: "protest_upheld_no_result", label: "Protest upheld - match is a no result", effect: { kind: "set_result", resultType: "no_result" }, needsTeam: false },
    ],
  },
  {
    caseType: "score_correction",
    label: "Score correction",
    ruleRef: "Disputes & protests",
    outcomes: [
      { id: "correction_approved", label: "Correction approved - organizer may amend the record", effect: { kind: "authorize_correction" }, needsTeam: false },
      { id: "correction_rejected", label: "Correction rejected - record stands", effect: { kind: "none" }, needsTeam: false },
    ],
  },
  {
    caseType: "abandonment",
    label: "Abandoned / interrupted match",
    ruleRef: "Weather & abandonment",
    outcomes: [
      { id: "no_result", label: "No result", effect: { kind: "set_result", resultType: "no_result" }, needsTeam: false },
      { id: "abandoned", label: "Abandoned (no points beyond the no-result rule)", effect: { kind: "set_result", resultType: "abandoned" }, needsTeam: false },
      { id: "tie_shared", label: "Declare a tie", effect: { kind: "set_result", resultType: "tie" }, needsTeam: false },
    ],
  },
  {
    caseType: "forfeit",
    label: "Forfeit / awarded win",
    ruleRef: "Forfeits & discipline",
    outcomes: [
      { id: "awarded_win", label: "Awarded win to the named team", effect: { kind: "set_result", resultType: "awarded_win" }, needsTeam: true },
      { id: "forfeit_by_team", label: "Forfeit by the named team (other team wins)", effect: { kind: "set_result", resultType: "forfeit" }, needsTeam: true },
    ],
  },
  {
    caseType: "tie_procedure",
    label: "Tied match procedure",
    ruleRef: "Tie-breaks",
    outcomes: [
      { id: "declare_tie", label: "Declare the match tied", effect: { kind: "set_result", resultType: "tie" }, needsTeam: false },
      { id: "awarded_win_tie", label: "Award the win to the named team (per tie rule)", effect: { kind: "set_result", resultType: "awarded_win" }, needsTeam: true },
    ],
  },
  {
    caseType: "penalty",
    label: "Points penalty / award",
    ruleRef: "Forfeits & discipline",
    outcomes: [
      { id: "penalty_applied", label: "Apply points adjustment to the named team", effect: { kind: "points_adjustment" }, needsTeam: true },
      { id: "penalty_not_applied", label: "No penalty", effect: { kind: "none" }, needsTeam: false },
    ],
  },
  {
    caseType: "eligibility",
    label: "Player eligibility",
    ruleRef: "Player eligibility",
    outcomes: [
      { id: "eligible", label: "Player eligible - result stands", effect: { kind: "none" }, needsTeam: false },
      { id: "ineligible_forfeit", label: "Player ineligible - forfeit by the named team", effect: { kind: "set_result", resultType: "forfeit" }, needsTeam: true },
    ],
  },
];

const dismissalList = z.array(DismissalSchema);

export const RulesetSchema = z.object({
  schemaVersion: z.literal(1).default(1),
  baseline: z.string().max(80).default("professional-underarm"),
  baselineNote: z
    .string()
    .default("Professional Underarm is a configurable starting point, not a universal official standard."),

  // --- Match format ---------------------------------------------------
  format: z.enum(["round_robin", "groups_knockout", "knockout", "manual"]).default("round_robin"),
  oversPerInnings: z.number().int().min(1).max(50).default(6),
  maxOversPerBowler: z.number().int().min(1).max(50).nullable().default(2),
  squadMax: z.number().int().min(2).max(30).default(12),
  playingXI: z.number().int().min(2).max(15).default(8),
  /** Wickets that end the innings. null = playing XI minus one. */
  wicketsToEndInnings: z.number().int().min(1).max(14).nullable().default(null),
  substitutePolicy: z.enum(["none", "fielding_only", "full"]).default("fielding_only"),
  inningsPerTeam: z.literal(1).default(1),
  consecutiveOversByBowler: z.boolean().default(false),

  // --- Ties / super over ------------------------------------------------
  tiePolicy: z.enum(["tie", "super_over", "committee"]).default("super_over"),
  superOverOvers: z.number().int().min(1).max(3).default(1),
  superOverWickets: z.number().int().min(1).max(5).default(2),
  superOverLimit: z.number().int().min(0).max(5).default(1),
  afterSuperOverTied: z.enum(["tie", "committee"]).default("tie"),

  // --- Scoring & extras -------------------------------------------------
  wideRuns: z.number().int().min(0).max(5).default(1),
  noBallRuns: z.number().int().min(0).max(5).default(1),
  wideIsLegalBall: z.boolean().default(false),
  noBallIsLegalBall: z.boolean().default(false),
  noBallCountsAsBallFaced: z.boolean().default(true),
  freeHitAfterNoBall: z.boolean().default(false),
  boundaryValues: z.array(z.number().int().min(1).max(8)).min(1).default([4, 6]),
  overEndSwitch: z.boolean().default(true),
  /** After a wicket: new batter takes the dismissed batter's end, or always takes strike. */
  newBatterPosition: z.enum(["dismissed_end", "on_strike"]).default("dismissed_end"),
  /** If false, runs completed before a catch do not count and batters do not cross. */
  runsCountOnCatch: z.boolean().default(false),

  // --- Dismissals ------------------------------------------------------
  enabledDismissals: dismissalList.default([
    "bowled",
    "caught",
    "run_out",
    "stumped",
    "hit_wicket",
    "retired_hurt",
    "retired_out",
    "obstructing_field",
  ]),
  /** Which dismissals credit the bowler. Run out must never be here. */
  bowlerCreditDismissals: dismissalList.default(["bowled", "caught", "stumped", "hit_wicket"]),
  dismissalsOnWide: dismissalList.default(["run_out", "stumped", "hit_wicket", "obstructing_field"]),
  dismissalsOnNoBall: dismissalList.default(["run_out", "obstructing_field"]),

  // --- Points & standings ------------------------------------------------
  pointsWin: z.number().min(0).max(20).default(2),
  pointsTie: z.number().min(0).max(20).default(1),
  pointsNoResult: z.number().min(0).max(20).default(1),
  pointsLoss: z.number().min(0).max(20).default(0),
  forfeitWinnerPoints: z.number().min(0).max(20).default(2),
  forfeitLoserPenalty: z.number().min(0).max(20).default(0),
  forfeitCountsAsPlayed: z.boolean().default(true),
  bonus: z
    .object({
      enabled: z.boolean().default(false),
      /** Chasing side wins with at least this many legal balls left (null = off). */
      minBallsRemaining: z.number().int().min(1).nullable().default(null),
      /** Defending side wins by at least this many runs (null = off). */
      minRunMargin: z.number().int().min(1).nullable().default(null),
      points: z.number().min(0).max(5).default(1),
    })
    .prefault({}),
  tieBreakOrder: z
    .array(z.enum(TIE_BREAK_KEYS))
    .min(1)
    .default(["points", "nrr", "wins", "head_to_head", "runs_scored"]),
  nrr: z
    .object({
      method: z.literal("conventional").default("conventional"),
      allOutUsesFullQuota: z.boolean().default(true),
      decimals: z.number().int().min(0).max(6).default(3),
    })
    .prefault({}),
  maxPointsAdjustment: z.number().min(0).max(10).default(2),

  // --- Awards / statistics -----------------------------------------------
  minBallsForStrikeRate: z.number().int().min(1).default(30),
  minBallsForEconomy: z.number().int().min(1).default(12),
  includeSuperOverInStats: z.boolean().default(false),
  maidensEnabled: z.boolean().default(true),
  potm: z
    .object({
      runPoints: z.number().min(0).default(1),
      wicketPoints: z.number().min(0).default(20),
      catchPoints: z.number().min(0).default(10),
      stumpingPoints: z.number().min(0).default(10),
      runOutPoints: z.number().min(0).default(10),
    })
    .prefault({}),

  // --- Committee case catalogue ------------------------------------------
  decisionCatalog: z.array(DecisionCatalogEntrySchema).default(DEFAULT_DECISION_CATALOG),
  appealsEnabled: z.boolean().default(false),

  // --- Custom rules (label + description + permitted values) -------------
  customRules: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        category: z.enum(RULE_CATEGORIES),
        label: z.string().min(1).max(120),
        description: z.string().max(1000).default(""),
        permittedValues: z.array(z.string().max(80)).max(12).default([]),
        selectedValue: z.string().max(80).default(""),
        scope: z.string().max(200).default("Whole tournament"),
      }),
    )
    .max(40)
    .default([]),
});
export type Ruleset = z.infer<typeof RulesetSchema>;

export function professionalUnderarmBaseline(): Ruleset {
  return RulesetSchema.parse({});
}

export function resolveWicketsLimit(rules: Ruleset, xiSize: number): number {
  const base = rules.wicketsToEndInnings ?? xiSize - 1;
  return Math.max(1, Math.min(base, xiSize - 1));
}

export function countsAsTeamWicket(type: DismissalType): boolean {
  return type !== "retired_hurt";
}

export interface RuleIssue {
  level: "error" | "warning";
  code: string;
  message: string;
  field?: string;
}

/** Flags impossible or conflicting rule combinations before the committee approves. */
export function validateRuleset(r: Ruleset): RuleIssue[] {
  const out: RuleIssue[] = [];
  const err = (code: string, message: string, field?: string) => out.push({ level: "error", code, message, field });
  const warn = (code: string, message: string, field?: string) => out.push({ level: "warning", code, message, field });

  if (r.playingXI > r.squadMax) err("XI_GT_SQUAD", "Playing XI cannot be larger than the maximum squad size.", "playingXI");
  if (r.wicketsToEndInnings !== null && r.wicketsToEndInnings > r.playingXI - 1)
    err("WICKETS_GT_XI", "Wickets to end an innings cannot exceed playing XI minus one.", "wicketsToEndInnings");
  if (r.maxOversPerBowler !== null) {
    const bowlersNeeded = Math.ceil(r.oversPerInnings / r.maxOversPerBowler);
    if (bowlersNeeded > r.playingXI)
      err("BOWLER_CAP_INFEASIBLE", `With ${r.maxOversPerBowler} over(s) per bowler you need ${bowlersNeeded} bowlers, more than the playing XI.`, "maxOversPerBowler");
    if (!r.consecutiveOversByBowler && bowlersNeeded < 2 && r.oversPerInnings > 1)
      err("BOWLER_CAP_CONSECUTIVE", "A bowler cannot bowl consecutive overs, so at least two bowlers are needed. Raise the per-bowler limit or allow consecutive overs.", "maxOversPerBowler");
  } else if (!r.consecutiveOversByBowler && r.oversPerInnings > 1 && r.playingXI < 2) {
    err("ONE_BOWLER", "Not enough bowlers for non-consecutive overs.", "playingXI");
  }
  if (r.bowlerCreditDismissals.includes("run_out")) err("RUNOUT_BOWLER_CREDIT", "A run out can never be credited to the bowler.", "bowlerCreditDismissals");
  for (const d of r.bowlerCreditDismissals)
    if (!r.enabledDismissals.includes(d)) err("CREDIT_NOT_ENABLED", `${d} credits the bowler but is not an enabled dismissal.`, "bowlerCreditDismissals");
  for (const d of [...r.dismissalsOnWide, ...r.dismissalsOnNoBall])
    if (!r.enabledDismissals.includes(d)) err("EXTRA_DISMISSAL_NOT_ENABLED", `${d} is allowed on a wide / no-ball but is not an enabled dismissal.`, "dismissalsOnWide");
  if (r.dismissalsOnNoBall.some((d) => ["bowled", "caught", "stumped", "hit_wicket"].includes(d)))
    warn("NOBALL_BOWLER_DISMISSAL", "Bowler-type dismissals on a no-ball are unusual - check this is intended.", "dismissalsOnNoBall");
  if (new Set(r.tieBreakOrder).size !== r.tieBreakOrder.length) err("TIEBREAK_DUP", "Tie-break order lists the same criterion twice.", "tieBreakOrder");
  if (r.tieBreakOrder[0] !== "points") warn("TIEBREAK_FIRST", "Points normally come first in the tie-break order.", "tieBreakOrder");
  if (r.tiePolicy === "super_over" && r.superOverLimit < 1) err("SUPER_OVER_LIMIT", "Super over is the tie policy but the limit is 0.", "superOverLimit");
  if (r.tiePolicy === "super_over" && r.superOverWickets < 1) err("SUPER_OVER_WICKETS", "Super over needs at least one wicket.", "superOverWickets");
  if (r.bonus.enabled && r.bonus.minBallsRemaining === null && r.bonus.minRunMargin === null)
    err("BONUS_NO_CRITERIA", "Bonus points are on but no criterion is set.", "bonus");
  if (r.pointsWin < r.pointsTie || r.pointsTie < r.pointsLoss) warn("POINTS_ORDER", "Win points are normally >= tie points >= loss points.", "pointsWin");
  if (r.minBallsForEconomy > r.oversPerInnings * 6 * 4) warn("MIN_BALLS_HIGH", "The economy qualification looks very high for this format.", "minBallsForEconomy");
  if (!r.boundaryValues.includes(4) && !r.boundaryValues.includes(6)) warn("BOUNDARY_VALUES", "Fours / sixes statistics only count boundaries worth 4 or 6.", "boundaryValues");
  for (const e of r.decisionCatalog)
    for (const o of e.outcomes)
      if (o.effect.kind === "set_result" && ["awarded_win", "forfeit"].includes(o.effect.resultType) && !o.needsTeam)
        err("OUTCOME_NEEDS_TEAM", `Outcome "${o.label}" names a winner/loser but is not marked as needing a team.`, "decisionCatalog");
  const ids = new Set<string>();
  for (const c of r.customRules) {
    if (ids.has(c.id)) err("CUSTOM_DUP", `Custom rule id "${c.id}" is used twice.`, "customRules");
    ids.add(c.id);
    if (c.permittedValues.length && c.selectedValue && !c.permittedValues.includes(c.selectedValue))
      err("CUSTOM_VALUE", `Custom rule "${c.label}" has a value that is not in its permitted list.`, "customRules");
  }
  return out;
}

export const hasErrors = (issues: RuleIssue[]) => issues.some((i) => i.level === "error");

/** Plain-language summary shown to scorekeepers and spectators. */
export function summarizeRuleset(r: Ruleset): { title: string; items: string[] }[] {
  const names = (l: string[]) => l.map((d) => d.replaceAll("_", " ")).join(", ") || "none";
  const maxOv = r.maxOversPerBowler === null ? "no limit" : `max ${r.maxOversPerBowler} over(s) each`;
  return [
    {
      title: "Match format",
      items: [
        `${r.oversPerInnings} overs per innings, ${r.playingXI} players a side (squad up to ${r.squadMax}).`,
        `Bowlers: ${maxOv}${r.consecutiveOversByBowler ? "" : "; no bowler may bowl two overs in a row"}.`,
        `Innings ends when ${r.wicketsToEndInnings ?? r.playingXI - 1} wickets fall, the overs are used, or the target is reached.`,
        `Substitutes: ${r.substitutePolicy.replaceAll("_", " ")}.`,
      ],
    },
    {
      title: "Scoring & extras",
      items: [
        `Wide = ${r.wideRuns} run(s)${r.wideIsLegalBall ? " and counts as a ball" : ", re-bowled"}.`,
        `No-ball = ${r.noBallRuns} run(s)${r.noBallIsLegalBall ? " and counts as a ball" : ", re-bowled"}${r.freeHitAfterNoBall ? "; next ball is a free hit" : ""}.`,
        `Boundaries worth ${r.boundaryValues.join(" / ")} runs are scored without running.`,
        r.overEndSwitch ? "Batters change ends at the end of every over." : "Batters do not change ends at the end of an over.",
      ],
    },
    {
      title: "Dismissals",
      items: [
        `Allowed: ${names(r.enabledDismissals)}.`,
        `Bowler is credited with: ${names(r.bowlerCreditDismissals)}. A run out never counts for the bowler.`,
        `After a wicket the new batter ${r.newBatterPosition === "on_strike" ? "takes strike" : "takes the dismissed batter's end"}.`,
      ],
    },
    {
      title: "Ties & results",
      items: [
        r.tiePolicy === "tie"
          ? "A tied match is a tie."
          : r.tiePolicy === "committee"
            ? "A tied match goes to the rules committee."
            : `A tied match goes to a ${r.superOverOvers}-over super over (up to ${r.superOverLimit}); if still tied: ${r.afterSuperOverTied === "tie" ? "it is a tie" : "committee decides"}.`,
        "Abandoned, forfeited or disputed matches are decided by the rules committee from a fixed list of allowed outcomes.",
      ],
    },
    {
      title: "Points & standings",
      items: [
        `Win ${r.pointsWin}, tie ${r.pointsTie}, no result ${r.pointsNoResult}, loss ${r.pointsLoss}.`,
        r.bonus.enabled ? `Bonus point (${r.bonus.points}) for a dominant win.` : "No bonus points.",
        `Tie-break order: ${r.tieBreakOrder.map((k) => k.replaceAll("_", " ")).join(" > ")}. Teams still level share a rank.`,
        `Net run rate: runs per over scored minus runs per over conceded; ${r.nrr.allOutUsesFullQuota ? "if a team is all out, the full overs quota is used as the overs faced" : "actual overs faced are used even when all out"}. Shown to ${r.nrr.decimals} decimals. No-result and abandoned matches are excluded.`,
      ],
    },
    {
      title: "Awards",
      items: [
        `Strike-rate award needs at least ${r.minBallsForStrikeRate} balls faced; economy award needs at least ${r.minBallsForEconomy} balls bowled.`,
        `Player of the Match = ${r.potm.runPoints} per run + ${r.potm.wicketPoints} per wicket + ${r.potm.catchPoints} per catch + ${r.potm.stumpingPoints} per stumping + ${r.potm.runOutPoints} per run out.`,
      ],
    },
  ];
}
