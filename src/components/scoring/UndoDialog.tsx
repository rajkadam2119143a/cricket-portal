import { useEffect, useState } from "react";
import { api, errMsg } from "../../lib/api";
import { effectiveEvents } from "../../lib/engine/scoring";
import type { ScoringEvent } from "../../lib/engine/types";
import { Alert, ConfirmDialog, Dialog, Loading } from "../ui";
import { ballPosition, plural, useStableCallback, type Act, type ManageData, type Names } from "./shared";

export function inningsLabel(data: ManageData, index: number): string {
  const inn = data.snapshot.state.innings[index];
  if (!inn) return "Innings";
  if (inn.kind === "super_over") return "Super over";
  return `Innings ${data.snapshot.state.innings.filter((i) => i.kind === "regular" && i.index <= inn.index).length}`;
}

/** Plain-language description of one scoring event. */
export function describeEvent(ev: ScoringEvent, data: ManageData, names: Names): string {
  for (const inn of data.snapshot.state.innings) {
    const rec = inn.balls.find((b) => b.eventId === ev.eventId);
    if (rec) return `${inningsLabel(data, inn.index)}, ${ballPosition(inn, ev.eventId)?.toLowerCase()}: ${rec.description}`;
  }
  switch (ev.eventType) {
    case "innings_start":
      return `Innings start (${names(ev.strikerId)} and ${names(ev.nonStrikerId)} batting, ${names(ev.bowlerId)} bowling)`;
    case "penalty":
      return `Penalty: ${plural(ev.runs, "run")} (${ev.reason})`;
    case "retire":
      return `${names(ev.batterId)} retired ${ev.kind === "hurt" ? "hurt" : "out"}`;
    case "innings_end":
      return `Innings ended early (${ev.reason})`;
    case "delivery":
      return "A delivery";
    default:
      return "An earlier event";
  }
}

/** Undo the most recent effective event. Scorekeepers can only ever undo the latest one. */
export function UndoDialog({ open, onClose, data, act, names }: { open: boolean; onClose: () => void; data: ManageData; act: Act; names: Names }) {
  const close = useStableCallback(onClose);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [target, setTarget] = useState<ScoringEvent | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoading(true);
    setLoadErr(null);
    setErr(null);
    setTarget(null);
    api
      .get<{ events: ScoringEvent[] }>(`/matches/${data.match.id}/events`)
      .then((r) => {
        if (!alive) return;
        const eff = effectiveEvents(r.events);
        setTarget(eff[eff.length - 1] ?? null);
      })
      .catch((e) => alive && setLoadErr(errMsg(e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, data.match.id]);

  async function undo(reason: string) {
    if (!target) return;
    setBusy(true);
    setErr(null);
    const r = await act({ event: { eventType: "undo", targetEventId: target.eventId, reason }, label: "Last ball undone", focusKey: "undo" });
    setBusy(false);
    if (r.ok || r.retryable) close();
    else setErr(r.message);
  }

  if (loading || loadErr || !target) {
    return (
      <Dialog open={open} title="Undo last ball" onClose={close} actions={<button type="button" className="btn btn-secondary" onClick={close}>Close</button>}>
        {loading ? <Loading label="Finding the last ball..." /> : loadErr ? <Alert kind="error">{loadErr}</Alert> : <p>There is nothing to undo.</p>}
      </Dialog>
    );
  }
  return (
    <ConfirmDialog open={open} title="Undo last ball" confirmLabel="Undo it" busy={busy} reasonLabel="Reason (a few words)" onConfirm={(r) => void undo(r)} onCancel={close}>
      <p style={{ marginTop: 0 }}>You are about to undo:</p>
      <p><b>{describeEvent(target, data, names)}</b></p>
      <p className="hint">The score goes back to how it was before. This is recorded in the audit log. Scorekeepers can only undo the most recent ball.</p>
      {err && <Alert kind="error">{err}</Alert>}
    </ConfirmDialog>
  );
}
