import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Card, ConfirmDialog, Icon, SaveState, TextField, useToast } from "../ui";
import { api, ApiFail, errMsg } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { fmtDateTime, fromLocalInput, toLocalInput } from "../../lib/format";
import { hasErrors, professionalUnderarmBaseline, RulesetSchema, validateRuleset, type RuleIssue, type Ruleset } from "../../lib/engine/rules";
import { validateGovernance } from "../../lib/engine/committee";
import type { PanelProps } from "../../lib/manageTypes";
import type { RuleProposal } from "../../lib/domain";
import RuleEditor from "./RuleEditor";
import { CatalogViewer, Disclosure, RulesSummary } from "./RuleField";
import { ProposalCard, VersionHistory } from "./RuleProposals";
import { governanceWords } from "./VotePanel";
import { FIELD_INFO, fieldLabel } from "./ruleText";
import "../../styles/rules.css";

/* ---------- helpers ---------- */
const normalize = (r: unknown): Ruleset => {
  const p = RulesetSchema.safeParse(r);
  return p.success ? p.data : professionalUnderarmBaseline();
};
/** Stable text form used to tell whether the draft differs from what is saved. */
const canon = (r: Ruleset): string => {
  const p = RulesetSchema.safeParse(r);
  return JSON.stringify(p.success ? p.data : r);
};
const groupOf = (field: string | undefined) => (field ? FIELD_INFO[field.split(".")[0]]?.group : undefined);

function mergeIssues(...lists: RuleIssue[][]): RuleIssue[] {
  const seen = new Set<string>();
  const out: RuleIssue[] = [];
  for (const l of lists)
    for (const i of l) {
      const k = `${i.level}|${i.code}|${i.message}`;
      if (!seen.has(k)) {
        seen.add(k);
        out.push(i);
      }
    }
  return out;
}

const NEXT_STEP: Record<string, string> = {
  XI_GT_SQUAD: "Raise the maximum squad size or lower the players per side.",
  WICKETS_GT_XI: "Lower the wickets that end an innings, or switch it to automatic.",
  BOWLER_CAP_INFEASIBLE: "Raise the overs each bowler may bowl, or allow more players per side.",
  BOWLER_CAP_CONSECUTIVE: "Raise the per-bowler limit or allow a bowler to bowl two overs in a row.",
  RUNOUT_BOWLER_CREDIT: "Untick Run out under wickets credited to the bowler.",
  CREDIT_NOT_ENABLED: "Either allow that dismissal or stop crediting it to the bowler.",
  EXTRA_DISMISSAL_NOT_ENABLED: "Either allow that dismissal or remove it from the wide / no-ball lists.",
  TIEBREAK_DUP: "Remove the repeated tie-break.",
  SUPER_OVER_LIMIT: "Set the most super overs to 1 or more, or choose a different tie policy.",
  SUPER_OVER_WICKETS: "Give the super over at least one wicket.",
  BONUS_NO_CRITERIA: "Fill in at least one bonus condition or switch bonus points off.",
  CUSTOM_VALUE: "Pick one of the permitted values for that custom rule.",
  CUSTOM_DUP: "Remove the duplicate custom rule.",
  OUTCOME_NEEDS_TEAM: "This comes from the standard decision list; reset to the baseline if it was changed.",
};

/** Turns an API failure into a sentence that tells the organizer what to do next. */
function explain(e: unknown): string {
  if (e instanceof ApiFail) {
    switch (e.code) {
      case "RULE_LOCKED":
        return "The Player of the Match formula and the net run rate method are locked once the first match has begun. Put those values back to match the current rulebook, then send again.";
      case "RULES_INVALID":
        return "Some rules conflict with each other. Fix the problems listed above, then send again.";
      case "PROPOSAL_PENDING":
        return "A proposal is already waiting for votes. Withdraw it first if you want to send a different version.";
      case "REASON_REQUIRED":
        return "Add a short reason for the amendment.";
      case "EFFECTIVE_REQUIRED":
        return "Choose when the amendment takes effect.";
      case "EFFECTIVE_PAST":
        return "Pick a time in the future. An amendment cannot take effect in the past.";
      case "GOVERNANCE_INVALID":
        return `The rules committee needs attention first: ${e.message} Fix it in the Committee step.`;
    }
  }
  return errMsg(e);
}

export default function RulesStep({ data, reload, onDirty }: PanelProps & { onDirty?: (dirty: boolean) => void }) {
  const t = data.tournament;
  const { user } = useAuth();
  const toast = useToast();
  const locked = t.status === "archived" || t.status === "deleted";
  const canEdit = data.canManage && !locked;
  const versions = t.rulebook.versions;
  const latest = useMemo(() => (versions.length ? versions.reduce((a, b) => (b.version > a.version ? b : a)) : null), [versions]);
  const isAmendment = versions.length > 0;
  const started = !!t.startedAt;

  /* ---- local draft ---- */
  const serverCanon = useMemo(() => canon(normalize(t.rulebook.draft)), [t.rulebook.draft]);
  const [draft, setDraftState] = useState<Ruleset>(() => normalize(t.rulebook.draft));
  const [savedCanon, setSavedCanon] = useState(serverCanon);
  const draftCanon = useMemo(() => canon(draft), [draft]);
  const dirty = draftCanon !== savedCanon;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  useEffect(() => {
    if (!dirtyRef.current) setDraftState(normalize(t.rulebook.draft));
    setSavedCanon(serverCanon);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverCanon]);
  const setDraft = useCallback((f: (d: Ruleset) => Ruleset) => setDraftState(f), []);
  useEffect(() => {
    onDirty?.(canEdit && dirty);
    return () => onDirty?.(false);
  }, [canEdit, dirty, onDirty]);

  /* ---- validation ---- */
  const parsed = useMemo(() => RulesetSchema.safeParse(draft), [draft]);
  const [serverIssues, setServerIssues] = useState<RuleIssue[]>([]);
  const schemaIssues = useMemo<RuleIssue[]>(() => {
    if (parsed.success) return [];
    const seen = new Set<string>();
    const out: RuleIssue[] = [];
    for (const i of parsed.error.issues) {
      const field = String(i.path[0] ?? "");
      if (seen.has(field)) continue;
      seen.add(field);
      out.push({ level: "error", code: "VALUE", field, message: `${fieldLabel(field)} has a value that is missing or out of range. Check the number or the ticked choices.` });
    }
    return out;
  }, [parsed]);
  const issues = useMemo(() => mergeIssues(schemaIssues, validateRuleset(draft), serverIssues), [schemaIssues, draft, serverIssues]);
  const errors = issues.filter((i) => i.level === "error");
  const warnings = issues.filter((i) => i.level === "warning");
  const problems = useMemo(() => {
    const m: Record<string, number> = {};
    for (const i of errors) {
      const g = groupOf(i.field);
      if (g) m[g] = (m[g] ?? 0) + 1;
    }
    return m;
  }, [errors]);

  /* ---- section state ---- */
  const [advOpen, setAdvOpen] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const toggle = (g: string) => setOpen((o) => ({ ...o, [g]: !o[g] }));
  const showField = (field: string | undefined) => {
    const g = groupOf(field);
    if (!g) return;
    setAdvOpen(true);
    setOpen((o) => ({ ...o, [g]: true }));
    window.setTimeout(() => document.getElementById(`rule-group-${g}`)?.scrollIntoView({ block: "start", behavior: "smooth" }), 60);
  };

  /* ---- save ---- */
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [savedOnce, setSavedOnce] = useState(false);
  const save = async (): Promise<boolean> => {
    if (!parsed.success) {
      setSaveErr("Some values are missing or out of range, so the draft cannot be saved yet. See the list above.");
      return false;
    }
    setSaving(true);
    setSaveErr(null);
    try {
      const r = await api.put<{ ruleset: Ruleset; issues: RuleIssue[] }>(`/tournaments/${t.id}/rules/draft`, { ruleset: draft });
      setServerIssues(r.issues ?? []);
      setSavedCanon(canon(normalize(r.ruleset)));
      setSavedOnce(true);
      await reload();
      return true;
    } catch (e) {
      setSaveErr(errMsg(e));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const [confirmReset, setConfirmReset] = useState(false);
  const reset = () => {
    setDraftState(professionalUnderarmBaseline());
    setServerIssues([]);
    setConfirmReset(false);
    toast("Rules reset to the Professional Underarm starting point. Save the draft to keep this.", "info");
  };

  /* ---- send to committee ---- */
  const pending = t.rulebook.proposals.filter((p) => p.status === "pending");
  const history = t.rulebook.proposals.filter((p) => p.status !== "pending").sort((a, b) => b.proposedAt.localeCompare(a.proposedAt));
  const [reason, setReason] = useState("");
  const [scope, setScope] = useState("Whole tournament");
  const [effective, setEffective] = useState(() => (started ? toLocalInput(new Date(Date.now() + 3600_000).toISOString()) : ""));
  const [submitting, setSubmitting] = useState(false);
  const [submitErr, setSubmitErr] = useState<string | null>(null);
  const govIssues = useMemo(() => validateGovernance(t.committee), [t.committee]);
  const unchanged = isAmendment && latest ? draftCanon === canon(latest.ruleset) : false;

  const blockers: string[] = [];
  if (!parsed.success || hasErrors(issues)) blockers.push("Fix the problems listed above.");
  if (pending.length) blockers.push("A proposal is already waiting for votes.");
  if (govIssues.length) blockers.push(`Set up the committee first: ${govIssues[0]}`);
  if (isAmendment && !reason.trim()) blockers.push("Give a reason for the amendment.");
  if (isAmendment && started && !effective) blockers.push("Choose when the amendment takes effect.");
  if (unchanged) blockers.push("Change at least one rule first - the draft matches the current rulebook.");

  const submit = async () => {
    setSubmitting(true);
    setSubmitErr(null);
    try {
      if (dirty && !(await save())) return;
      const body = { reason: reason.trim(), scope: scope.trim() || "Whole tournament", ...(isAmendment && effective ? { effectiveFrom: fromLocalInput(effective) } : {}) };
      await api.post<{ proposal: RuleProposal }>(`/tournaments/${t.id}/rules/proposals`, body);
      toast("Sent to the committee. Members can now vote.", "success");
      setReason("");
      await reload();
    } catch (e) {
      if (e instanceof ApiFail && Array.isArray(e.data.issues) && e.code === "RULES_INVALID") setServerIssues(e.data.issues as RuleIssue[]);
      setSubmitErr(explain(e));
    } finally {
      setSubmitting(false);
    }
  };

  /* ---- what the read-only view shows ---- */
  const viewRuleset = latest?.ruleset ?? normalize(t.rulebook.draft);
  const userId = user?.id;
  const baseRuleset = latest?.ruleset ?? null;

  return (
    <div className="stack-lg rules">
      {locked && (
        <Alert kind="warning" title="Rules are read-only">
          This tournament is {t.status}. Restore it from the Lifecycle tab if you need to change the rulebook.
        </Alert>
      )}

      {/* Is there an approved rulebook? */}
      {versions.length > 0 ? (
        <Alert kind="success" title={<><Icon name="check" /> {data.activeVersion ? `Rulebook version ${data.activeVersion} is approved and in force.` : `Rulebook version ${latest?.version} is approved and starts ${fmtDateTime(latest?.effectiveFrom, t.timezone)}.`}</>}>
          The tournament can be published. Any change from here is an amendment that the committee votes on.
        </Alert>
      ) : (
        <Alert kind="warning" title={<><Icon name="alert" /> No approved rulebook yet</>}>
          {pending.length ? "The committee is voting on the rulebook. " : "The committee must approve a rulebook before the tournament can be published. "}
          Scorers and spectators will only see rules once they are approved.
        </Alert>
      )}

      {canEdit ? (
        <>
          <Card title="Start from Professional Underarm" tint>
            <p>
              This is a ready-made set of rules you can use as is or change. It is a <strong>configurable starting point, not an official standard</strong>, so check every rule suits your tournament.
            </p>
            <p className="text-small">{draft.baselineNote}</p>
            <button type="button" className="btn btn-secondary" onClick={() => setConfirmReset(true)}>Reset to baseline</button>
            <ConfirmDialog open={confirmReset} title="Reset all rules to the baseline?" confirmLabel="Reset to baseline" onConfirm={reset} onCancel={() => setConfirmReset(false)}>
              <p>Every rule in your draft, including custom rules, goes back to the Professional Underarm starting point. Nothing is saved until you press Save draft, and approved versions are not touched.</p>
            </ConfirmDialog>
          </Card>

          <Card title="Your rules in plain words">
            <p className="text-small text-muted">This is exactly what scorers and spectators will read. It updates as you change the advanced rules below.</p>
            <RulesSummary ruleset={parsed.success ? parsed.data : draft} />
          </Card>

          {errors.length > 0 && (
            <Alert kind="error" title={<><Icon name="alert" /> {errors.length} {errors.length === 1 ? "problem" : "problems"} to fix before the committee can see this</>}>
              <ul>
                {errors.map((i) => (
                  <li key={`${i.code}-${i.message}`}>
                    <strong>{fieldLabel(i.field)}:</strong> {i.message} {NEXT_STEP[i.code] ?? "Change the value, then save."}
                    {groupOf(i.field) && (
                      <>
                        {" "}
                        <button type="button" className="btn-link" onClick={() => showField(i.field)}>Show this setting</button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </Alert>
          )}
          {warnings.length > 0 && (
            <Alert kind="warning" title={<><Icon name="info" /> Worth a second look (these do not block approval)</>}>
              <ul>
                {warnings.map((i) => (
                  <li key={`${i.code}-${i.message}`}>
                    <strong>{fieldLabel(i.field)}:</strong> {i.message}
                    {groupOf(i.field) && (
                      <>
                        {" "}
                        <button type="button" className="btn-link" onClick={() => showField(i.field)}>Show this setting</button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </Alert>
          )}

          <Disclosure id="rules-advanced" level={2} title="Advanced rules" hint="Change any rule. The defaults are fine for most tournaments." open={advOpen} onToggle={() => setAdvOpen((v) => !v)} problems={errors.length}>
            <RuleEditor draft={draft} setDraft={setDraft} methodsLocked={started} problems={problems} open={open} toggle={toggle} />
          </Disclosure>

          <div className="sticky-bar rules-savebar">
            <div className="cluster cluster--between">
              <div role="status" aria-live="polite">
                {saving ? (
                  <SaveState state="pending" />
                ) : saveErr ? (
                  <SaveState state="error" detail={saveErr} />
                ) : dirty ? (
                  <span className="save-state save-state--pending"><Icon name="alert" />Unsaved changes</span>
                ) : (
                  <SaveState state={savedOnce ? "saved" : "idle"} />
                )}
                {!dirty && !savedOnce && !saveErr && <span className="text-small text-muted">Draft is up to date.</span>}
              </div>
              <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={saving || !dirty}>
                {saving ? "Saving..." : "Save draft"}
              </button>
            </div>
          </div>
        </>
      ) : (
        <Card title={versions.length ? `Approved rulebook (version ${latest?.version})` : "Draft rulebook (not yet approved)"}>
          {!data.canManage && <p className="text-small text-muted">Only the organizer can edit the rulebook. When a proposal is waiting, you can read it and vote below.</p>}
          <RulesSummary ruleset={viewRuleset} />
          <details className="how rules-section">
            <summary>What the committee is allowed to decide</summary>
            <CatalogViewer catalog={viewRuleset.decisionCatalog} maxAdjustment={viewRuleset.maxPointsAdjustment} />
          </details>
        </Card>
      )}

      {/* Proposals waiting for votes */}
      {pending.length > 0 && (
        <section aria-labelledby="rules-pending">
          <h2 id="rules-pending">Waiting for the committee</h2>
          {pending.map((p) => (
            <ProposalCard key={p.id} p={p} t={t} baseRuleset={p.baseVersion ? versions.find((v) => v.version === p.baseVersion)?.ruleset ?? baseRuleset : null} userId={userId} canManage={data.canManage} locked={locked} onChanged={reload} />
          ))}
        </section>
      )}

      {/* Send to committee */}
      {canEdit && (
        <Card title={isAmendment ? "Send an amendment to the committee" : "Send to the committee for approval"}>
          <div className="stack">
            <p>
              {isAmendment
                ? "Changes to an approved rulebook are amendments. The committee votes, and the new version applies from the time you choose."
                : "The committee votes on your draft. Once it is approved it becomes version 1 and the tournament can be published."}
            </p>
            <ul className="rules-list text-small">
              {governanceWords(t.committee).map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
            {isAmendment && started && (
              <Alert kind="info" title={<><Icon name="lock" /> The tournament has started</>}>
                Completed matches are never recalculated. Matches that begin after the effective time use the new rules. The Player of the Match formula and the net run rate method are locked now that the first match has begun.
              </Alert>
            )}
            {submitErr && <Alert kind="error" title="Could not send it">{submitErr}</Alert>}
            <div className="field">
              <label htmlFor="rules-reason">{isAmendment ? "Reason for the change (required)" : "Why these rules? (optional)"}</label>
              <textarea id="rules-reason" rows={3} maxLength={600} value={reason} onChange={(e) => setReason(e.target.value)} aria-required={isAmendment} />
              <div className="hint">The committee and the public history will see this.</div>
            </div>
            <TextField label="Applies to" value={scope} onChange={setScope} maxLength={200} hint={'For example "Whole tournament" or "Knockout matches only".'} />
            {isAmendment && (
              <TextField label={started ? "Takes effect from (required)" : "Takes effect from (optional)"} type="datetime-local" value={effective} onChange={setEffective} hint={`Times are in your browser's time zone. ${started ? "It cannot be in the past." : "Leave empty to apply as soon as it is approved."}`} />
            )}
            <div className="cluster">
              <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={submitting || blockers.length > 0}>
                {submitting ? "Sending..." : isAmendment ? "Send amendment to committee" : "Send to committee for approval"}
              </button>
              {dirty && <span className="text-small text-muted">Your unsaved changes will be saved first.</span>}
            </div>
            {blockers.length > 0 && (
              <div className="text-small" role="status">
                <strong>Before you can send:</strong>
                <ul className="rules-list">
                  {blockers.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Card>
      )}

      {history.length > 0 && (
        <section aria-labelledby="rules-history">
          <h2 id="rules-history">Earlier proposals</h2>
          {history.map((p) => (
            <ProposalCard key={p.id} p={p} t={t} baseRuleset={null} userId={userId} canManage={data.canManage} locked={locked} onChanged={reload} />
          ))}
        </section>
      )}

      <VersionHistory versions={versions} activeVersion={data.activeVersion} timezone={t.timezone} />
    </div>
  );
}
