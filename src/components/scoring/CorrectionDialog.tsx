import { useEffect, useMemo, useState } from "react";
import { api, errMsg } from "../../lib/api";
import { applyEvent, effectiveEvents, emptyMatchState } from "../../lib/engine/scoring";
import type { DeliveryEvent, DeliveryInput, MatchContext, ScoringEvent } from "../../lib/engine/types";
import { Alert, ConfirmDialog, Dialog, Loading } from "../ui";
import { BallEditor } from "./BallEditor";
import { describeEvent } from "./UndoDialog";
import { draftFromDelivery, useStableCallback, type Act, type ManageData, type Names, type Situation } from "./shared";

type Stage = "list" | "edit" | "confirm";

/** Organizer only: replace an earlier delivery. Audited, needs a reason, and the whole match is re-scored from the event log. */
export function CorrectionDialog({ open, onClose, data, act, names }: { open: boolean; onClose: () => void; data: ManageData; act: Act; names: Names }) {
  const close = useStableCallback(onClose);
  const backToEdit = useStableCallback(() => setStage("edit"));
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [eff, setEff] = useState<ScoringEvent[]>([]);
  const [stage, setStage] = useState<Stage>("list");
  const [target, setTarget] = useState<DeliveryEvent | null>(null);
  const [sit, setSit] = useState<Situation | null>(null);
  const [replacement, setReplacement] = useState<DeliveryInput | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoading(true);
    setLoadErr(null);
    setStage("list");
    setTarget(null);
    setErr(null);
    api
      .get<{ events: ScoringEvent[] }>(`/matches/${data.match.id}/events`)
      .then((r) => alive && setEff(effectiveEvents(r.events)))
      .catch((e) => alive && setLoadErr(errMsg(e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, data.match.id]);

  const deliveries = useMemo(() => eff.filter((e): e is DeliveryEvent => e.eventType === "delivery").reverse(), [eff]);

  function choose(ev: DeliveryEvent) {
    // Rebuild the innings exactly as it stood just before this ball, so the form offers the right batters and bowlers.
    const ctx: MatchContext = { matchId: data.match.id, teamAId: data.match.teamAId, teamBId: data.match.teamBId, scheduledOvers: data.match.overs, toss: data.match.toss, xi: data.match.xi, rules: data.rules };
    try {
      let st = emptyMatchState(ctx);
      for (const e of eff) {
        if (e.eventId === ev.eventId) break;
        st = applyEvent(ctx, st, e).state;
      }
      const inn = st.innings[st.innings.length - 1];
      if (!inn || inn.status !== "in_progress") throw new Error("This ball is not in an innings that was in progress.");
      setSit({ rules: data.rules, inn, battingXI: data.match.xi[inn.battingTeamId] ?? [], bowlingXI: data.match.xi[inn.bowlingTeamId] ?? [] });
      setTarget(ev);
      setReplacement(null);
      setErr(null);
      setStage("edit");
    } catch (e) {
      setErr(`Could not rebuild the innings at that ball: ${errMsg(e)}`);
    }
  }

  async function submit(reason: string) {
    if (!target || !replacement) return;
    setBusy(true);
    setErr(null);
    const r = await act({ event: { eventType: "correction", targetEventId: target.eventId, reason, replacement }, label: "Earlier ball corrected", focusKey: "correct" });
    setBusy(false);
    if (r.ok || r.retryable) close();
    else {
      setErr(r.message);
      setStage("edit");
    }
  }

  return (
    <>
      <Dialog open={open && stage !== "confirm"} title="Correct an earlier ball" onClose={close}>
        {loading ? (
          <Loading label="Loading the ball-by-ball record..." />
        ) : loadErr ? (
          <Alert kind="error">{loadErr}</Alert>
        ) : stage === "list" || !target || !sit ? (
          <div className="stack">
            <p className="hint" style={{ margin: 0 }}>
              Choose the ball to replace. The new entry replaces the old one and the score is recalculated from there. Everything is recorded in the audit log.
            </p>
            {err && <Alert kind="error">{err}</Alert>}
            {deliveries.length === 0 ? (
              <p>There are no deliveries to correct yet.</p>
            ) : (
              <ul className="list-plain event-list" aria-label="Deliveries, latest first">
                {deliveries.map((d) => (
                  <li key={d.eventId}>
                    <button type="button" className="choice choice--row" onClick={() => choose(d)}>
                      <span className="choice__label">{describeEvent(d, data, names)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="dialog__actions">
              <button type="button" className="btn btn-secondary" onClick={close}>Close</button>
            </div>
          </div>
        ) : (
          <div className="stack">
            <p className="hint" style={{ margin: 0 }}>
              Correcting: <b>{describeEvent(target, data, names)}</b>
            </p>
            <BallEditor
              sit={sit}
              names={names}
              initial={draftFromDelivery(replacement ?? target.delivery)}
              bowlerId={target.delivery.bowlerId}
              reviewAlways
              submitLabel="Continue"
              error={err}
              onCancel={() => setStage("list")}
              onSubmit={(d) => {
                setReplacement(d);
                setStage("confirm");
              }}
            />
          </div>
        )}
      </Dialog>
      <ConfirmDialog
        open={open && stage === "confirm"}
        title="Replace this ball?"
        confirmLabel="Correct the ball"
        busy={busy}
        reasonLabel="Reason for the correction"
        onConfirm={(r) => void submit(r)}
        onCancel={backToEdit}
      >
        {target && <p style={{ marginTop: 0 }}>Old entry: <b>{describeEvent(target, data, names)}</b></p>}
        <p className="hint">Later balls are re-scored. If the change makes a later ball impossible (for example a different batter is out), the server refuses it and tells you why. This is an audited change.</p>
      </ConfirmDialog>
    </>
  );
}
