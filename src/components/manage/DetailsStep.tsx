import { useState } from "react";
import { Alert, Card, useToast } from "../ui";
import { api, errMsg } from "../../lib/api";
import type { PanelProps } from "../../lib/manageTypes";
import DetailsForm, { detailsFrom, detailsPayload, type DetailsValues } from "./DetailsForm";
import { isLocked, LockedBanner } from "./shared";

export default function DetailsStep({ data, reload, onDirty }: PanelProps & { onDirty?: (d: boolean) => void }) {
  const t = data.tournament;
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locked = isLocked(t) || !data.canManage;

  const save = async (v: DetailsValues) => {
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/tournaments/${t.id}`, { details: detailsPayload(v), ...(t.status === "draft" ? { setupStep: 2 } : {}) });
      toast("Tournament details saved.", "success");
      await reload();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <LockedBanner tournament={t} />
      <Card title="Tournament details">
        {t.status !== "draft" && <Alert kind="info">Changing the name or dates here updates the public page straight away.</Alert>}
        <DetailsForm key={t.version} initial={detailsFrom(t)} submitLabel="Save details" busy={busy} disabled={locked} error={error} onSubmit={save} onDirty={onDirty} />
      </Card>
    </div>
  );
}
