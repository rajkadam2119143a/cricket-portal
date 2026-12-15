import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Card, PageHead } from "../components/ui";
import DetailsForm, { detailsPayload, emptyDetails, type DetailsValues } from "../components/manage/DetailsForm";
import { api, errMsg } from "../lib/api";
import type { Tournament } from "../lib/domain";
import "../styles/manage.css";

export default function TournamentNewPage() {
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const initial = useMemo(emptyDetails, []);

  const create = async (v: DetailsValues) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ tournament: Tournament }>("/tournaments", detailsPayload(v));
      // Step 1 is done; remember that so the draft can be resumed from step 2.
      await api.patch(`/tournaments/${r.tournament.id}`, { setupStep: 2 }).catch(() => undefined);
      nav(`/dashboard/t/${r.tournament.id}?step=rules`);
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHead title="Create a tournament" subtitle="Step 1 of 6: the basics. Everything is saved as a private draft, so you can leave and come back any time." actions={<Link className="btn btn-secondary" to="/dashboard">Cancel</Link>} />
      <div className="progress" role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={6} aria-valuenow={1}><span style={{ width: "calc(100% / 6)" }} /></div>
      <Card>
        <DetailsForm initial={initial} submitLabel="Create tournament and continue" busy={busy} error={error} onSubmit={create} />
      </Card>
      <p className="hint">Next you will set the rules, add teams and players, build the fixtures, choose the rules committee and publish.</p>
    </div>
  );
}
