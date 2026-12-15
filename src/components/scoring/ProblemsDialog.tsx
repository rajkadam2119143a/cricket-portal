import { useState } from "react";
import { api, errMsg } from "../../lib/api";
import { Alert, Dialog, Field, SelectField, TextField, useToast } from "../ui";
import { useStableCallback, type ManageData } from "./shared";

/** Match problems: ask the committee to decide an abandonment, forfeit etc. Only outcomes from the rulebook can be requested. */
export function ProblemsDialog({ open, onClose, data }: { open: boolean; onClose: () => void; data: ManageData }) {
  const close = useStableCallback(onClose);
  return (
    <Dialog open={open} title="Match problems" onClose={close}>
      <ProblemsForm data={data} onClose={close} />
    </Dialog>
  );
}

function ProblemsForm({ data, onClose }: { data: ManageData; onClose: () => void }) {
  const toast = useToast();
  const catalog = data.rules.decisionCatalog;
  const [caseType, setCaseType] = useState("");
  const [outcomeId, setOutcomeId] = useState("");
  const [teamId, setTeamId] = useState("");
  const [points, setPoints] = useState("");
  const [notes, setNotes] = useState("");
  const [evidence, setEvidence] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const entry = catalog.find((c) => c.caseType === caseType);
  const outcome = entry?.outcomes.find((o) => o.id === outcomeId);
  const needsPoints = outcome?.effect.kind === "points_adjustment";
  const teams = [data.match.teamAId, data.match.teamBId].map((id) => data.teams.find((t) => t.id === id)).filter((t): t is NonNullable<typeof t> => !!t);
  const ok = !!outcome && (!outcome.needsTeam || !!teamId) && (!needsPoints || (points.trim() !== "" && Number.isInteger(Number(points)))) && notes.trim().length >= 3;

  async function send() {
    if (!entry || !outcome) return;
    setBusy(true);
    setErr(null);
    try {
      await api.post(`/matches/${data.match.id}/decisions`, {
        caseType: entry.caseType,
        outcomeId: outcome.id,
        ...(outcome.needsTeam ? { teamId } : {}),
        ...(needsPoints ? { adjustmentPoints: Number(points) } : {}),
        notes: notes.trim(),
        evidence: evidence.trim(),
      });
      toast("Your request was sent to the committee. The match score is unchanged.", "success");
      onClose();
    } catch (e) {
      setErr(errMsg(e));
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <Alert kind="info" title="The committee decides">
        Use this when play cannot continue or the result is in doubt (rain, a team not turning up, a dispute). You can only ask for outcomes the tournament rules allow. Sending a request does not end the match or change the score.
      </Alert>
      {err && <Alert kind="error">{err}</Alert>}
      <SelectField label="What happened?" value={caseType} onChange={(v) => { setCaseType(v); setOutcomeId(""); setTeamId(""); }} placeholder="Choose a type of problem" options={catalog.map((c) => ({ value: c.caseType, label: c.label }))} hint={entry ? `Rule reference: ${entry.ruleRef}` : undefined} />
      {entry && <SelectField label="What should the committee decide?" value={outcomeId} onChange={(v) => { setOutcomeId(v); setTeamId(""); }} placeholder="Choose an outcome" options={entry.outcomes.map((o) => ({ value: o.id, label: o.label }))} />}
      {outcome?.needsTeam && <SelectField label="Which team?" value={teamId} onChange={setTeamId} placeholder="Choose a team" options={teams.map((t) => ({ value: t.id, label: t.name }))} />}
      {needsPoints && <TextField label={`Points adjustment (whole number, up to ${data.rules.maxPointsAdjustment} either way)`} value={points} onChange={setPoints} inputMode="numeric" />}
      <Field label="Explain what happened" hint="Be factual: what, when, who was told.">
        {(id, d) => <textarea id={id} rows={3} maxLength={1500} value={notes} onChange={(e) => setNotes(e.target.value)} aria-describedby={d} />}
      </Field>
      <Field label="Evidence (optional)" hint="For example names of witnesses or a link to a photo.">
        {(id, d) => <textarea id={id} rows={2} maxLength={1500} value={evidence} onChange={(e) => setEvidence(e.target.value)} aria-describedby={d} />}
      </Field>
      <div className="dialog__actions">
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="btn btn-primary" onClick={() => void send()} disabled={!ok || busy}>{busy ? "Sending..." : "Send to the committee"}</button>
      </div>
    </div>
  );
}
