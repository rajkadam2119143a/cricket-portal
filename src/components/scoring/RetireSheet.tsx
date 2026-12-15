import { useState } from "react";
import { Alert, Dialog } from "../ui";
import { ChoiceGroup, incomingCandidates, useStableCallback, type Act, type Names, type Situation } from "./shared";

/** Retire a batter (hurt / out). The incoming batter is only asked for when the innings carries on. */
export function RetireSheet({ open, onClose, act, sit, names }: { open: boolean; onClose: () => void; act: Act; sit: Situation; names: Names }) {
  const close = useStableCallback(onClose);
  return (
    <Dialog open={open} title="Retire a batter" onClose={close}>
      <RetireForm act={act} sit={sit} names={names} onClose={close} />
    </Dialog>
  );
}

function RetireForm({ act, sit, names, onClose }: { act: Act; sit: Situation; names: Names; onClose: () => void }) {
  const { rules, inn } = sit;
  const [batter, setBatter] = useState("");
  const [kind, setKind] = useState<"" | "hurt" | "out">("");
  const [incoming, setIncoming] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const kinds = [
    ...(rules.enabledDismissals.includes("retired_hurt") ? [{ value: "hurt", label: "Retired hurt", hint: "not counted as a wicket" }] : []),
    ...(rules.enabledDismissals.includes("retired_out") ? [{ value: "out", label: "Retired out", hint: "counts as a wicket" }] : []),
  ];
  const candidates = incomingCandidates(sit);
  const ends = kind === "out" && inn.wickets + 1 >= inn.wicketsLimit;
  const ready = !!batter && !!kind && (ends || !!incoming);

  async function save() {
    if (!kind) return;
    setBusy(true);
    setErr(null);
    const r = await act({
      event: { eventType: "retire", batterId: batter, kind, ...(incoming && !ends ? { incomingBatterId: incoming } : {}) },
      label: `${names(batter)} retired ${kind === "hurt" ? "hurt" : "out"}`,
      focusKey: "retire",
    });
    setBusy(false);
    if (r.ok || r.retryable) onClose();
    else setErr(r.message);
  }

  if (!kinds.length) {
    return (
      <div className="stack">
        <Alert kind="info">Retirements are not enabled in this tournament's rules.</Alert>
        <div className="dialog__actions"><button type="button" className="btn btn-secondary" onClick={onClose}>Close</button></div>
      </div>
    );
  }
  return (
    <div className="stack">
      {err && <Alert kind="error" title="That was not saved">{err}</Alert>}
      <ChoiceGroup
        legend="Which batter is retiring?"
        value={batter}
        onChange={setBatter}
        items={[inn.strikerId, inn.nonStrikerId].filter((x): x is string => !!x).map((id) => ({ value: id, label: names(id), hint: id === inn.strikerId ? "on strike" : "non-striker" }))}
      />
      <ChoiceGroup legend="Type of retirement" value={kind} onChange={(v) => setKind(v as "hurt" | "out")} items={kinds} />
      {kind && (ends ? (
        <Alert kind="info">This ends the innings, so no new batter is needed.</Alert>
      ) : candidates.length ? (
        <ChoiceGroup legend="Who comes in next?" value={incoming} onChange={setIncoming} items={candidates.map((id) => ({ value: id, label: names(id) }))} hint="Only players who have not yet batted are listed." />
      ) : (
        <Alert kind="warning">Everyone in the playing XI has already batted, so nobody can come in.</Alert>
      ))}
      <div className="dialog__actions">
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="btn btn-primary" onClick={save} disabled={!ready || busy}>{busy ? "Saving..." : "Save retirement"}</button>
      </div>
    </div>
  );
}
