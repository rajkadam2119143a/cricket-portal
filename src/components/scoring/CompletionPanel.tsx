import { useState } from "react";
import { Link } from "react-router-dom";
import { api, errMsg, ApiFail } from "../../lib/api";
import { Alert, Card, Check, ConfirmDialog, Icon, TextField } from "../ui";
import { useStableCallback, type ManageData } from "./shared";

interface CompleteResponse {
  status: "completed" | "result_pending";
  openedCase: string | null;
}

/** Final step: confirm the calculated result (before) or show it with the public link (after). */
export function CompletionPanel({ data, onRefresh, canScore }: { data: ManageData; onRefresh: () => Promise<void>; canScore: boolean }) {
  const { match, progress } = data;
  const finished = match.status === "completed" || match.status === "result_pending";
  const [fielding, setFielding] = useState(false);
  const [notes, setNotes] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const cancel = useStableCallback(() => setConfirm(false));

  const publicLink = (
    <Link className="btn btn-primary" to={`/m/${match.id}`}>
      <Icon name="link" />
      View the public match page
    </Link>
  );

  if (finished) {
    const summary = match.official?.summary ?? match.calculated?.summary ?? "The match is complete.";
    return (
      <Card title={match.status === "completed" ? "Match complete" : "Result pending"} tint>
        <div className="stack">
          <p style={{ margin: 0 }}><b>{summary}</b></p>
          {match.status === "result_pending" && <Alert kind="info" title="The committee will decide">The scores are final, but the result is pending until the committee decides. It will show on the public page once decided.</Alert>}
          <div>{publicLink}</div>
        </div>
      </Card>
    );
  }

  const proposed = progress.proposed;
  async function finalize() {
    setBusy(true);
    setErr(null);
    try {
      await api.post<CompleteResponse>(`/matches/${match.id}/complete`, { fieldingConfirmed: fielding, notes: notes.trim() || undefined, confirm: true });
      setConfirm(false);
      await onRefresh();
    } catch (e) {
      if (e instanceof ApiFail && e.code === "ALREADY_COMPLETE") {
        setConfirm(false);
        await onRefresh();
      } else setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Match finished - confirm the result">
      <div className="stack">
        <p style={{ margin: 0 }}>
          Calculated result: <b>{proposed?.summary ?? "The result could not be calculated."}</b>
        </p>
        {proposed?.requiresCase && <Alert kind="info" title="This result needs the committee">The committee will decide; the result is pending. Finalizing records the scores and opens a case for them.</Alert>}
        {err && <Alert kind="error" title="Could not finalize">{err}</Alert>}
        {canScore ? (
          <>
            <Check label="I have recorded all catches, stumpings and run outs" checked={fielding} onChange={setFielding} hint="Fielding credit counts towards awards. If a fielder was missed, undo or correct that ball first." />
            <TextField label="Notes for the organizer (optional)" value={notes} onChange={setNotes} maxLength={500} />
            <div>
              <button type="button" className="btn btn-primary btn-lg" disabled={!proposed || busy} onClick={() => setConfirm(true)}>
                Finalize result
              </button>
            </div>
          </>
        ) : (
          <Alert kind="info">Only the scorekeeper or organizer can finalize the result.</Alert>
        )}
      </div>
      <ConfirmDialog
        open={confirm}
        title="Finalize this result?"
        confirmLabel="Finalize result"
        busy={busy}
        onConfirm={() => void finalize()}
        onCancel={cancel}
      >
        <p style={{ marginTop: 0 }}><b>{proposed?.summary}</b></p>
        <p>
          This locks the scores and updates the standings. After this, only the organizer can correct a ball, and only with an approved committee ruling.
          {!fielding && " You have not ticked that all fielding is recorded."}
        </p>
        {err && <Alert kind="error">{err}</Alert>}
      </ConfirmDialog>
    </Card>
  );
}
