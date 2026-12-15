import { useState, type ReactNode } from "react";
import { Alert, Icon, SelectField, TextField } from "../ui";
import { DISMISSALS, RULE_CATEGORIES, TIE_BREAK_KEYS, type Ruleset, type RuleCategory } from "../../lib/engine/rules";
import { CheckGroup, CatalogViewer, Disclosure, NumField, OptionalNumField, ToggleField, type ChoiceOption } from "./RuleField";
import { CATEGORY_HINT, CATEGORY_LABEL, DISMISSAL_LABEL, TIE_BREAK_LABEL, newRuleId } from "./ruleText";
import "../../styles/rules.css";

type Draft = Ruleset;
const dismissalOptions = (only?: string[], notes: Record<string, string> = {}): ChoiceOption<(typeof DISMISSALS)[number]>[] =>
  DISMISSALS.map((d) => ({ value: d, label: DISMISSAL_LABEL[d], disabled: (only ? !only.includes(d) : false) || d in notes, note: notes[d] }));

export interface RuleEditorProps {
  draft: Draft;
  setDraft: (f: (d: Draft) => Draft) => void;
  /** Player of the Match formula and NRR method are frozen once the first match has begun. */
  methodsLocked: boolean;
  problems: Record<string, number>;
  open: Record<string, boolean>;
  toggle: (group: string) => void;
}

export default function RuleEditor({ draft, setDraft, methodsLocked, problems, open, toggle }: RuleEditorProps) {
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const group = (key: RuleCategory | "custom", title: string, hint: string, body: ReactNode) => (
    <Disclosure key={key} id={`rule-group-${key}`} title={title} hint={hint} open={!!open[key]} onToggle={() => toggle(key)} problems={problems[key] ?? 0}>
      {body}
    </Disclosure>
  );

  /* ---- tie-break ordering ---- */
  const [addKey, setAddKey] = useState("");
  const order = draft.tieBreakOrder;
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    const a = [...order];
    [a[i], a[j]] = [a[j], a[i]];
    set("tieBreakOrder", a);
  };
  const unused = TIE_BREAK_KEYS.filter((k) => !order.includes(k));

  /* ---- custom rule form ---- */
  const [cr, setCr] = useState({ category: "match_format" as RuleCategory, label: "", description: "", permitted: "", selected: "", scope: "Whole tournament" });
  const [crError, setCrError] = useState<string | null>(null);
  const permittedList = [...new Set(cr.permitted.split(",").map((s) => s.trim()).filter(Boolean))];
  const addCustom = () => {
    if (!cr.label.trim()) return setCrError("Give the rule a short name, for example \"Rain-affected matches\".");
    if (permittedList.length > 12) return setCrError("Use at most 12 permitted values.");
    if (permittedList.length && cr.selected && !permittedList.includes(cr.selected)) return setCrError("The chosen value must be one of the permitted values.");
    setCrError(null);
    set("customRules", [
      ...draft.customRules,
      { id: newRuleId(), category: cr.category, label: cr.label.trim(), description: cr.description.trim(), permittedValues: permittedList, selectedValue: cr.selected, scope: cr.scope.trim() || "Whole tournament" },
    ]);
    setCr({ category: cr.category, label: "", description: "", permitted: "", selected: "", scope: "Whole tournament" });
  };
  const updateCustom = (id: string, patch: Partial<Draft["customRules"][number]>) => set("customRules", draft.customRules.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  const enabled = draft.enabledDismissals as string[];
  const bonus = draft.bonus;

  return (
    <div className="rules-groups">
      {group(
        "match_format",
        CATEGORY_LABEL.match_format,
        CATEGORY_HINT.match_format,
        <div className="stack">
          <SelectField
            label="Tournament format"
            value={draft.format}
            onChange={(v) => set("format", v as Draft["format"])}
            options={[
              { value: "round_robin", label: "Round robin (every team plays every other team)" },
              { value: "groups_knockout", label: "Groups, then knockout" },
              { value: "knockout", label: "Knockout" },
              { value: "manual", label: "Manual (the organizer builds the fixtures)" },
            ]}
            hint="Decides how the standings and the champion are worked out."
          />
          <div className="field-row">
            <NumField label="Overs per innings" value={draft.oversPerInnings} onChange={(n) => set("oversPerInnings", n)} min={1} max={50} hint="Each team bats once for this many overs." />
            <OptionalNumField label="Maximum overs per bowler" value={draft.maxOversPerBowler} onChange={(n) => set("maxOversPerBowler", n)} min={1} max={50} offLabel="No limit per bowler" onDefault={2} hint="Stops one bowler from bowling the whole innings." />
          </div>
          <ToggleField label="A bowler may bowl two overs in a row" checked={draft.consecutiveOversByBowler} onChange={(v) => set("consecutiveOversByBowler", v)} hint="Usually off, so the bowling is shared." />
          <OptionalNumField label="Wickets that end an innings" value={draft.wicketsToEndInnings} onChange={(n) => set("wicketsToEndInnings", n)} min={1} max={14} offLabel="Automatic (players per side minus one)" onDefault={Math.max(1, draft.playingXI - 1)} hint="The innings ends when this many batters are out." />
        </div>,
      )}

      {group(
        "scoring_extras",
        CATEGORY_LABEL.scoring_extras,
        CATEGORY_HINT.scoring_extras,
        <div className="stack">
          <div className="field-row">
            <NumField label="Runs for a wide" value={draft.wideRuns} onChange={(n) => set("wideRuns", n)} min={0} max={5} hint="Penalty runs added to the batting side." />
            <NumField label="Runs for a no-ball" value={draft.noBallRuns} onChange={(n) => set("noBallRuns", n)} min={0} max={5} hint="Penalty runs added to the batting side." />
          </div>
          <ToggleField label="A wide counts as one of the six balls" checked={draft.wideIsLegalBall} onChange={(v) => set("wideIsLegalBall", v)} hint="Off means the ball is bowled again." />
          <ToggleField label="A no-ball counts as one of the six balls" checked={draft.noBallIsLegalBall} onChange={(v) => set("noBallIsLegalBall", v)} hint="Off means the ball is bowled again." />
          <ToggleField label="A no-ball counts as a ball faced by the batter" checked={draft.noBallCountsAsBallFaced} onChange={(v) => set("noBallCountsAsBallFaced", v)} hint="Affects the batter's strike rate." />
          <ToggleField label="The next ball after a no-ball is a free hit" checked={draft.freeHitAfterNoBall} onChange={(v) => set("freeHitAfterNoBall", v)} hint="The batter cannot be bowled or caught off a free hit." />
          <CheckGroup
            legend="Boundary values"
            hint="Shots worth these runs are boundaries and are scored without running."
            options={[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: n, label: String(n) }))}
            value={draft.boundaryValues}
            onChange={(v) => set("boundaryValues", v)}
          />
          <ToggleField label="Batters change ends after every over" checked={draft.overEndSwitch} onChange={(v) => set("overEndSwitch", v)} hint="Normally on." />
          <SelectField
            label="Where a new batter stands after a wicket"
            value={draft.newBatterPosition}
            onChange={(v) => set("newBatterPosition", v as Draft["newBatterPosition"])}
            options={[
              { value: "dismissed_end", label: "At the end the dismissed batter was at" },
              { value: "on_strike", label: "On strike, facing the next ball" },
            ]}
            hint="Decides who faces the next ball after a dismissal."
          />
          <ToggleField label="Runs already completed count when a catch is taken" checked={draft.runsCountOnCatch} onChange={(v) => set("runsCountOnCatch", v)} hint="Off means those runs are cancelled and the batters do not cross." />
        </div>,
      )}

      {group(
        "dismissals",
        CATEGORY_LABEL.dismissals,
        CATEGORY_HINT.dismissals,
        <div className="stack">
          <CheckGroup
            legend="Ways a batter can be out"
            hint="Untick a way of getting out to switch it off for this tournament."
            options={dismissalOptions()}
            value={draft.enabledDismissals}
            onChange={(next) =>
              setDraft((d) => ({
                ...d,
                enabledDismissals: next,
                bowlerCreditDismissals: d.bowlerCreditDismissals.filter((x) => next.includes(x)),
                dismissalsOnWide: d.dismissalsOnWide.filter((x) => next.includes(x)),
                dismissalsOnNoBall: d.dismissalsOnNoBall.filter((x) => next.includes(x)),
              }))
            }
          />
          <CheckGroup
            legend="Wickets credited to the bowler"
            hint="These count in the bowler's wicket tally."
            options={dismissalOptions(enabled, { run_out: "A run out never counts for the bowler." })}
            value={draft.bowlerCreditDismissals}
            onChange={(v) => set("bowlerCreditDismissals", v)}
          />
          <CheckGroup legend="Allowed off a wide" hint="Ways a batter can still be out when the ball is a wide." options={dismissalOptions(enabled)} value={draft.dismissalsOnWide} onChange={(v) => set("dismissalsOnWide", v)} />
          <CheckGroup legend="Allowed off a no-ball" hint="Ways a batter can still be out when the ball is a no-ball." options={dismissalOptions(enabled)} value={draft.dismissalsOnNoBall} onChange={(v) => set("dismissalsOnNoBall", v)} />
        </div>,
      )}

      {group(
        "eligibility_substitutions",
        CATEGORY_LABEL.eligibility_substitutions,
        CATEGORY_HINT.eligibility_substitutions,
        <div className="stack">
          <div className="field-row">
            <NumField label="Players per side" value={draft.playingXI} onChange={(n) => set("playingXI", n)} min={2} max={15} hint="How many players take the field for each team." />
            <NumField label="Maximum squad size" value={draft.squadMax} onChange={(n) => set("squadMax", n)} min={2} max={30} hint="Largest roster a team may register. Cannot be below players per side." />
          </div>
          <SelectField
            label="Substitutes"
            value={draft.substitutePolicy}
            onChange={(v) => set("substitutePolicy", v as Draft["substitutePolicy"])}
            options={[
              { value: "none", label: "No substitutes" },
              { value: "fielding_only", label: "Fielding substitutes only" },
              { value: "full", label: "Full substitutes (may bat and bowl)" },
            ]}
            hint="What a replacement player is allowed to do."
          />
        </div>,
      )}

      {group(
        "points_standings",
        CATEGORY_LABEL.points_standings,
        CATEGORY_HINT.points_standings,
        <div className="stack">
          <div className="field-row rules-cols-4">
            <NumField label="Win" value={draft.pointsWin} onChange={(n) => set("pointsWin", n)} min={0} max={20} whole={false} />
            <NumField label="Tie" value={draft.pointsTie} onChange={(n) => set("pointsTie", n)} min={0} max={20} whole={false} />
            <NumField label="No result" value={draft.pointsNoResult} onChange={(n) => set("pointsNoResult", n)} min={0} max={20} whole={false} />
            <NumField label="Loss" value={draft.pointsLoss} onChange={(n) => set("pointsLoss", n)} min={0} max={20} whole={false} />
          </div>
          <p className="hint">Table points for each result. Normally a win is worth the most and a loss the least.</p>
          <ToggleField label="Give bonus points for a dominant win" checked={bonus.enabled} onChange={(v) => set("bonus", { ...bonus, enabled: v })} hint="Rewards teams that win quickly or by a big margin." />
          {bonus.enabled && (
            <div className="rules-nested stack">
              <OptionalNumField label="Chasing team wins with balls to spare" value={bonus.minBallsRemaining} onChange={(n) => set("bonus", { ...bonus, minBallsRemaining: n })} min={1} offLabel="Not used" onDefault={12} hint="Bonus if the chasing side wins with at least this many balls left." />
              <OptionalNumField label="Defending team wins by runs" value={bonus.minRunMargin} onChange={(n) => set("bonus", { ...bonus, minRunMargin: n })} min={1} offLabel="Not used" onDefault={20} hint="Bonus if the defending side wins by at least this many runs." />
              <NumField label="Bonus points awarded" value={bonus.points} onChange={(n) => set("bonus", { ...bonus, points: n })} min={0} max={5} whole={false} />
            </div>
          )}
          <fieldset className="rules-checks">
            <legend>Net run rate (NRR)</legend>
            <p className="hint">Runs scored per over minus runs conceded per over. {methodsLocked ? "Locked because the first match has begun." : "Locked once the first match begins."}</p>
            <ToggleField label="If a team is all out, use the full overs quota as overs faced" checked={draft.nrr.allOutUsesFullQuota} onChange={(v) => set("nrr", { ...draft.nrr, allOutUsesFullQuota: v })} disabled={methodsLocked} hint="This is the conventional method." />
            <NumField label="Decimal places shown" value={draft.nrr.decimals} onChange={(n) => set("nrr", { ...draft.nrr, decimals: n })} min={0} max={6} disabled={methodsLocked} />
          </fieldset>
        </div>,
      )}

      {group(
        "tie_breaks",
        CATEGORY_LABEL.tie_breaks,
        CATEGORY_HINT.tie_breaks,
        <div className="stack">
          <p className="hint">Teams level on the first rule are separated by the next one, and so on. Use the arrows to reorder.</p>
          <ol className="rules-order">
            {order.map((k, i) => (
              <li key={k} className="rules-order__row">
                <span className="rules-order__pos" aria-hidden="true">{i + 1}</span>
                <span className="rules-order__label">{TIE_BREAK_LABEL[k]}</span>
                <span className="cluster">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${TIE_BREAK_LABEL[k]} up`}>Up</button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => move(i, 1)} disabled={i === order.length - 1} aria-label={`Move ${TIE_BREAK_LABEL[k]} down`}>Down</button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => set("tieBreakOrder", order.filter((x) => x !== k))} disabled={order.length === 1} aria-label={`Remove ${TIE_BREAK_LABEL[k]}`}>Remove</button>
                </span>
              </li>
            ))}
          </ol>
          {unused.length > 0 && (
            <div className="rules-add">
              <SelectField label="Add another tie-break" value={addKey} onChange={setAddKey} placeholder="Choose a rule to add" options={unused.map((k) => ({ value: k, label: TIE_BREAK_LABEL[k] }))} />
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!addKey}
                onClick={() => {
                  set("tieBreakOrder", [...order, addKey as (typeof TIE_BREAK_KEYS)[number]]);
                  setAddKey("");
                }}
              >
                <Icon name="plus" />
                Add to the end
              </button>
            </div>
          )}
        </div>,
      )}

      {group(
        "weather_abandonment",
        CATEGORY_LABEL.weather_abandonment,
        CATEGORY_HINT.weather_abandonment,
        <div className="stack">
          <SelectField
            label="When a match is tied"
            value={draft.tiePolicy}
            onChange={(v) => set("tiePolicy", v as Draft["tiePolicy"])}
            options={[
              { value: "tie", label: "It stays a tie" },
              { value: "super_over", label: "Play a super over" },
              { value: "committee", label: "The rules committee decides" },
            ]}
            hint="Abandoned or rained-off matches always go to the committee, who can only pick from the outcomes in the Disputes section."
          />
          {draft.tiePolicy === "super_over" && (
            <div className="rules-nested stack">
              <div className="field-row rules-cols-3">
                <NumField label="Overs in a super over" value={draft.superOverOvers} onChange={(n) => set("superOverOvers", n)} min={1} max={3} />
                <NumField label="Wickets in a super over" value={draft.superOverWickets} onChange={(n) => set("superOverWickets", n)} min={1} max={5} />
                <NumField label="Most super overs" value={draft.superOverLimit} onChange={(n) => set("superOverLimit", n)} min={0} max={5} hint="Use 1 or more." />
              </div>
              <SelectField label="If the super over is also tied" value={draft.afterSuperOverTied} onChange={(v) => set("afterSuperOverTied", v as Draft["afterSuperOverTied"])} options={[{ value: "tie", label: "It is a tie" }, { value: "committee", label: "The rules committee decides" }]} />
            </div>
          )}
        </div>,
      )}

      {group(
        "forfeits_discipline",
        CATEGORY_LABEL.forfeits_discipline,
        CATEGORY_HINT.forfeits_discipline,
        <div className="stack">
          <div className="field-row">
            <NumField label="Points for the team that gets the win" value={draft.forfeitWinnerPoints} onChange={(n) => set("forfeitWinnerPoints", n)} min={0} max={20} whole={false} hint="Given when the other team forfeits." />
            <NumField label="Points taken from the forfeiting team" value={draft.forfeitLoserPenalty} onChange={(n) => set("forfeitLoserPenalty", n)} min={0} max={20} whole={false} hint="0 means no extra penalty." />
          </div>
          <ToggleField label="A forfeit counts as a played match" checked={draft.forfeitCountsAsPlayed} onChange={(v) => set("forfeitCountsAsPlayed", v)} hint="Affects the Played column in the table." />
        </div>,
      )}

      {group(
        "disputes_protests",
        CATEGORY_LABEL.disputes_protests,
        CATEGORY_HINT.disputes_protests,
        <div className="stack">
          <ToggleField label="Allow a decided case to be reopened (appeals)" checked={draft.appealsEnabled} onChange={(v) => set("appealsEnabled", v)} hint="Earlier votes and decisions always stay on record." />
          <NumField label="Largest points adjustment the committee may make" value={draft.maxPointsAdjustment} onChange={(n) => set("maxPointsAdjustment", n)} min={0} max={10} whole={false} hint="Applies to penalties and awards. The committee cannot go beyond this." />
          <div>
            <h4>What the committee can decide</h4>
            <p className="hint">The committee never types a result. For each kind of case it can only choose one of these outcomes. This list is part of the standard rulebook.</p>
            <CatalogViewer catalog={draft.decisionCatalog} maxAdjustment={draft.maxPointsAdjustment} />
          </div>
        </div>,
      )}

      {group(
        "awards",
        CATEGORY_LABEL.awards,
        CATEGORY_HINT.awards,
        <div className="stack">
          <div className="field-row">
            <NumField label="Minimum balls faced for the strike-rate award" value={draft.minBallsForStrikeRate} onChange={(n) => set("minBallsForStrikeRate", n)} min={1} hint="Stops a batter with two balls topping the list." />
            <NumField label="Minimum balls bowled for the economy award" value={draft.minBallsForEconomy} onChange={(n) => set("minBallsForEconomy", n)} min={1} hint="Six balls make one over." />
          </div>
          <ToggleField label="Super over runs and wickets count in player statistics" checked={draft.includeSuperOverInStats} onChange={(v) => set("includeSuperOverInStats", v)} hint="Usually off." />
          <ToggleField label="Count maiden overs" checked={draft.maidensEnabled} onChange={(v) => set("maidensEnabled", v)} />
          <fieldset className="rules-checks">
            <legend>Player of the Match points</legend>
            <p className="hint">Each player scores points from these values and the highest total wins. {methodsLocked ? "Locked because the first match has begun." : "Locked once the first match begins."}</p>
            <div className="field-row rules-cols-3">
              <NumField label="Per run" value={draft.potm.runPoints} onChange={(n) => set("potm", { ...draft.potm, runPoints: n })} min={0} whole={false} disabled={methodsLocked} />
              <NumField label="Per wicket" value={draft.potm.wicketPoints} onChange={(n) => set("potm", { ...draft.potm, wicketPoints: n })} min={0} whole={false} disabled={methodsLocked} />
              <NumField label="Per catch" value={draft.potm.catchPoints} onChange={(n) => set("potm", { ...draft.potm, catchPoints: n })} min={0} whole={false} disabled={methodsLocked} />
              <NumField label="Per stumping" value={draft.potm.stumpingPoints} onChange={(n) => set("potm", { ...draft.potm, stumpingPoints: n })} min={0} whole={false} disabled={methodsLocked} />
              <NumField label="Per run out" value={draft.potm.runOutPoints} onChange={(n) => set("potm", { ...draft.potm, runOutPoints: n })} min={0} whole={false} disabled={methodsLocked} />
            </div>
          </fieldset>
        </div>,
      )}

      {group(
        "custom",
        "Custom rules",
        "Anything else this tournament needs to write down.",
        <div className="stack">
          <p className="hint">Custom rules are recorded in the rulebook and shown to everyone. They do not change scoring by themselves.</p>
          {draft.customRules.length === 0 && <p className="text-small text-muted">No custom rules yet.</p>}
          {draft.customRules.map((c) => (
            <div key={c.id} className="rules-custom">
              <div className="cluster cluster--between">
                <strong>{c.label}</strong>
                <span className="tag">{CATEGORY_LABEL[c.category]}</span>
              </div>
              {c.description && <p className="text-small">{c.description}</p>}
              <p className="text-small text-muted">Applies to: {c.scope}</p>
              {c.permittedValues.length > 0 ? (
                <SelectField label="Chosen value" value={c.selectedValue} onChange={(v) => updateCustom(c.id, { selectedValue: v })} placeholder="No value chosen" options={c.permittedValues.map((v) => ({ value: v, label: v }))} />
              ) : (
                <TextField label="Value" value={c.selectedValue} onChange={(v) => updateCustom(c.id, { selectedValue: v })} maxLength={80} />
              )}
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => set("customRules", draft.customRules.filter((x) => x.id !== c.id))}>
                Remove this rule
              </button>
            </div>
          ))}
          {draft.customRules.length < 40 && (
            <fieldset className="rules-checks">
              <legend>Add a custom rule</legend>
              <div className="stack">
                {crError && <Alert kind="error">{crError}</Alert>}
                <TextField label="Rule name" value={cr.label} onChange={(v) => setCr({ ...cr, label: v })} maxLength={120} hint="A short title, for example &quot;Rain-affected matches&quot;." />
                <SelectField label="Category" value={cr.category} onChange={(v) => setCr({ ...cr, category: v as RuleCategory })} options={RULE_CATEGORIES.map((k) => ({ value: k, label: CATEGORY_LABEL[k] }))} />
                <div className="field">
                  <label htmlFor="cr-desc">Description (optional)</label>
                  <textarea id="cr-desc" rows={3} maxLength={1000} value={cr.description} onChange={(e) => setCr({ ...cr, description: e.target.value })} />
                  <div className="hint">Explain the rule in a sentence or two.</div>
                </div>
                <TextField label="Permitted values (optional)" value={cr.permitted} onChange={(v) => setCr({ ...cr, permitted: v })} hint="Separate choices with commas, for example: Yes, No. Leave empty for free text." />
                {permittedList.length > 0 ? (
                  <SelectField label="Chosen value" value={cr.selected} onChange={(v) => setCr({ ...cr, selected: v })} placeholder="No value chosen" options={permittedList.map((v) => ({ value: v, label: v }))} />
                ) : (
                  <TextField label="Value (optional)" value={cr.selected} onChange={(v) => setCr({ ...cr, selected: v })} maxLength={80} />
                )}
                <TextField label="Applies to" value={cr.scope} onChange={(v) => setCr({ ...cr, scope: v })} maxLength={200} hint="For example &quot;Whole tournament&quot; or &quot;Knockout matches&quot;." />
                <button type="button" className="btn btn-secondary" onClick={addCustom}>
                  <Icon name="plus" />
                  Add rule
                </button>
              </div>
            </fieldset>
          )}
        </div>,
      )}
    </div>
  );
}
