import { useMemo, useState } from "react";
import { Alert, Card, Field, SelectField, useToast } from "../ui";
import { api, ApiFail, errMsg } from "../../lib/api";
import { fmtDateTime, STATUS_TEXT, teamIndex } from "../../lib/format";
import { validateCaseProposal } from "../../lib/engine/committee";
import type { CaseType, Ruleset } from "../../lib/engine/rules";
import type { ManageData } from "../../lib/manageTypes";
import { CASE_TYPE_LABEL, describeEffect } from "./ruleText";
import "../../styles/rules.css";

type FieldErrors = Partial<Record<"match" | "caseType" | "outcome" | "team" | "adjustment" | "notes", string>>;

/** Open a committee case. Outcomes come only from the approved rulebook's decision list - never free text. */
export default function CaseForm({ data, rules, rulesVersion, onOpened, onCancel }: { data: ManageData; rules: Ruleset | null; rulesVersion: number | null; onOpened: () => Promise<void>; onCancel: () => void }) {
  const t = data.tournament;
  const toast = useToast();
  const idx = useMemo(() => teamIndex(data.teams), [data.teams]);
  const [fixtureId, setFixtureId] = useState("");
  const [caseType, setCaseType] = useState("");
  const [outcomeId, setOutcomeId] = useState("");
  const [teamId, setTeamId] = useState("");
  const [adjustment, setAdjustment] = useState("");
  const [notes, setNotes] = useState("");
  const [evidence, setEvidence] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!rules)
    return (
      <Alert kind="warning" title="Cases need an approved rulebook">
        The committee can only decide cases that the approved rulebook allows. Get a rulebook approved in the Rules tab first.
      </Alert>
    );

  const fixture = data.fixtures.find((f) => f.id === fixtureId);
  const entry = rules.decisionCatalog.find((e) => e.caseType === caseType);
  const outcome = entry?.outcomes.find((o) => o.id === outcomeId);
  const isAdjustment = outcome?.effect.kind === "points_adjustment";
  const sorted = [...data.fixtures].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const max = rules.maxPointsAdjustment;

  const submit = async () => {
    const errs: FieldErrors = {};
    if (!fixture) errs.match = "Choose the match this case is about.";
    if (!entry) errs.caseType = "Choose what kind of case this is.";
    if (entry && !outcome) errs.outcome = "Choose the outcome you are proposing.";
    if (outcome?.needsTeam && !teamId) errs.team = "Choose one of the two teams for this outcome.";
    if (!notes.trim()) errs.notes = "Explain why the case is being opened so the committee has the facts.";
    const adj = isAdjustment ? Number(adjustment) : null;
    if (fixture && entry && outcome) {
      const v = validateCaseProposal(rules, { caseType: entry.caseType as CaseType, outcomeId, teamId: outcome.needsTeam ? teamId : null, adjustmentPoints: adj }, [fixture.teamAId, fixture.teamBId]);
      if (!v.ok) {
        if (v.code.startsWith("ADJUSTMENT")) errs.adjustment = v.message;
        else if (v.code === "TEAM_REQUIRED") errs.team = v.message;
        else errs.outcome = v.message;
      }
    }
    setErrors(errs);
    setFormError(null);
    if (Object.keys(errs).length || !fixture || !entry || !outcome) return;
    setBusy(true);
    try {
      await api.post(`/matches/${t.id}_${fixture.id}/decisions`, {
        caseType: entry.caseType,
        outcomeId,
        teamId: outcome.needsTeam ? teamId : null,
        adjustmentPoints: adj,
        notes: notes.trim(),
        evidence: evidence.trim(),
      });
      toast("Case opened. The committee can now vote.", "success");
      await onOpened();
    } catch (e) {
      if (e instanceof ApiFail && e.code === "OUTCOME_NOT_PERMITTED") setErrors({ outcome: e.message });
      else if (e instanceof ApiFail && e.code === "CASE_TYPE_NOT_PERMITTED") setErrors({ caseType: e.message });
      else if (e instanceof ApiFail && e.code === "TEAM_REQUIRED") setErrors({ team: e.message });
      else if (e instanceof ApiFail && (e.code === "ADJUSTMENT_TOO_LARGE" || e.code === "ADJUSTMENT_REQUIRED" || e.code === "ADJUSTMENT_NOT_ALLOWED")) setErrors({ adjustment: e.message });
      else setFormError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Open a case">
      <div className="stack">
        <p className="text-small text-muted">Rulebook version {rulesVersion ?? "-"} decides what the committee may rule on. You propose one of the permitted outcomes; the committee then votes.</p>
        {formError && <Alert kind="error" title="Could not open the case">{formError}</Alert>}
        <SelectField
          label="Match"
          value={fixtureId}
          onChange={(v) => {
            setFixtureId(v);
            setTeamId("");
          }}
          placeholder="Choose a match"
          error={errors.match}
          options={sorted.map((f) => ({ value: f.id, label: `${idx[f.teamAId]?.name ?? "Team A"} vs ${idx[f.teamBId]?.name ?? "Team B"} - ${fmtDateTime(f.scheduledAt, t.timezone)} (${STATUS_TEXT[f.status]})` }))}
        />
        <SelectField
          label="Kind of case"
          value={caseType}
          onChange={(v) => {
            setCaseType(v);
            setOutcomeId("");
            setTeamId("");
            setAdjustment("");
          }}
          placeholder="Choose a kind of case"
          error={errors.caseType}
          hint={entry ? `Rule reference: ${entry.ruleRef}` : "Only the kinds of case in the approved rulebook are listed."}
          options={rules.decisionCatalog.map((e) => ({ value: e.caseType, label: e.label || CASE_TYPE_LABEL[e.caseType] }))}
        />
        {entry && (
          <SelectField
            label="Proposed outcome"
            value={outcomeId}
            onChange={(v) => {
              setOutcomeId(v);
              setTeamId("");
              setAdjustment("");
            }}
            placeholder="Choose an outcome"
            error={errors.outcome}
            hint={outcome ? describeEffect(outcome.effect, max) : "These are the only outcomes the rulebook permits for this kind of case."}
            options={entry.outcomes.map((o) => ({ value: o.id, label: o.label }))}
          />
        )}
        {outcome?.needsTeam && (
          <SelectField
            label="Which team?"
            value={teamId}
            onChange={setTeamId}
            placeholder={fixture ? "Choose a team" : "Choose a match first"}
            error={errors.team}
            options={fixture ? [fixture.teamAId, fixture.teamBId].map((id) => ({ value: id, label: idx[id]?.name ?? id })) : []}
          />
        )}
        {isAdjustment && (
          <Field label="Points adjustment" hint={`A whole number from -${max} to ${max}, not 0. Negative deducts points; positive awards them.`} error={errors.adjustment}>
            {(id, d) => <input id={id} type="number" inputMode="numeric" step={1} min={-max} max={max} value={adjustment} onChange={(e) => setAdjustment(e.target.value)} aria-describedby={d} aria-invalid={!!errors.adjustment} />}
          </Field>
        )}
        <Field label="Notes" hint="What happened and why the case is being opened." error={errors.notes}>
          {(id, d) => <textarea id={id} rows={3} maxLength={1500} value={notes} onChange={(e) => setNotes(e.target.value)} aria-describedby={d} aria-invalid={!!errors.notes} />}
        </Field>
        <Field label="Evidence (optional)" hint="Links, times, names of witnesses or other facts for the committee.">
          {(id, d) => <textarea id={id} rows={2} maxLength={1500} value={evidence} onChange={(e) => setEvidence(e.target.value)} aria-describedby={d} />}
        </Field>
        <div className="cluster">
          <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={busy}>
            {busy ? "Opening..." : "Open case"}
          </button>
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
        </div>
      </div>
    </Card>
  );
}
