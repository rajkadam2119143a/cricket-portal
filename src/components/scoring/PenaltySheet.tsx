import { useState } from "react";
import { Alert, Dialog, TextField } from "../ui";
import { ChoiceGroup, plural, useStableCallback, type Act } from "./shared";

/** Penalty runs: choose runs, give a reason, review, save. */
export function PenaltySheet({ open, onClose, act, battingTeam }: { open: boolean; onClose: () => void; act: Act; battingTeam: string }) {
  const close = useStableCallback(onClose);
  return (
    <Dialog open={open} title="Penalty runs" onClose={close}>
      <PenaltyForm act={act} battingTeam={battingTeam} onClose={close} />
    </Dialog>
  );
}

function PenaltyForm({ act, battingTeam, onClose }: { act: Act; battingTeam: string; onClose: () => void }) {
  const [runs, setRuns] = useState("5");
  const [reason, setReason] = useState("");
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const n = Number(runs);
  const ok = n >= 1 && n <= 10 && reason.trim().length >= 3;

  async function save() {
    setBusy(true);
    setErr(null);
    const r = await act({ event: { eventType: "penalty", runs: n, reason: reason.trim() }, label: `Penalty, ${plural(n, "run")}`, focusKey: "penalty" });
    setBusy(false);
    if (r.ok || r.retryable) onClose();
    else setErr(r.message);
  }

  return (
    <div className="stack">
      {err && <Alert kind="error" title="That was not saved">{err}</Alert>}
      {!review ? (
        <>
          <p className="hint" style={{ margin: 0 }}>Penalty runs are added to the batting team's score ({battingTeam}). They do not count as a ball.</p>
          <ChoiceGroup legend="Penalty runs" value={runs} onChange={setRuns} items={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => ({ value: String(v), label: String(v) }))} />
          <TextField label="Reason" value={reason} onChange={setReason} maxLength={200} hint="For example: ball tampering warning, slow over rate." />
          <div className="dialog__actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="button" className="btn btn-primary" disabled={!ok} onClick={() => setReview(true)}>Review</button>
          </div>
        </>
      ) : (
        <>
          <ul className="summary-list" aria-label="Summary of the penalty">
            <li>{plural(n, "penalty run")} to {battingTeam}.</li>
            <li>Reason: {reason.trim()}</li>
          </ul>
          <div className="dialog__actions">
            <button type="button" className="btn btn-secondary" onClick={() => setReview(false)} disabled={busy}>Back</button>
            <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>{busy ? "Saving..." : "Save penalty"}</button>
          </div>
        </>
      )}
    </div>
  );
}
