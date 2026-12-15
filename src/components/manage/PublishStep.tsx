import { useState } from "react";
import { Link } from "react-router-dom";
import { Alert, Async, Card, ConfirmDialog, Icon, useToast } from "../ui";
import { ApiFail, api, errMsg } from "../../lib/api";
import { useLoad } from "../../hooks/useLoad";
import type { PanelProps } from "../../lib/manageTypes";
import { LockedBanner } from "./shared";

interface Readiness {
  ok: boolean;
  items: { id: string; ok: boolean; blocking: boolean; message: string }[];
}

const FIX: Record<string, { step: string; label: string }> = {
  rulebook: { step: "rules", label: "Go to Rules" },
  committee: { step: "committee", label: "Go to Committee" },
  teams: { step: "teams", label: "Go to Teams" },
  rosters: { step: "teams", label: "Go to Teams" },
  fixtures: { step: "fixtures", label: "Go to Fixtures" },
  scorekeepers: { step: "fixtures", label: "Assign scorekeepers" },
};

export default function PublishStep({ data, reload, onPublished }: PanelProps & { onPublished?: () => void }) {
  const t = data.tournament;
  const toast = useToast();
  const state = useLoad(() => api.get<Readiness>(`/tournaments/${t.id}/readiness`), [t.id, t.version, data.teamsVersion, data.fixturesVersion]);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const publish = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/tournaments/${t.id}/publish`, { confirm: true });
      toast("Tournament published. It is now public.", "success");
      setConfirm(false);
      await reload();
      onPublished?.();
    } catch (e) {
      setConfirm(false);
      setError(e instanceof ApiFail && e.code === "NOT_READY" ? `${e.message} Fix the items marked "Needs fixing", then try again.` : errMsg(e));
      void state.reload();
    } finally {
      setBusy(false);
    }
  };

  if (t.status !== "draft") {
    return (
      <div className="stack">
        <LockedBanner tournament={t} />
        <Alert kind="success" title="This tournament is already published">Public page: <Link to={`/t/${t.slug}`}>/t/{t.slug}</Link></Alert>
      </div>
    );
  }

  return (
    <div className="stack">
      <Card title="Ready to publish?">
        <p>Check the list below. Items marked <strong>Needs fixing</strong> must be done first. <strong>Optional</strong> items can be finished later.</p>
        <Async state={state}>
          {(r) => (
            <>
              <ul className="check-list">
                {r.items.map((i) => {
                  const kind = i.ok ? "ok" : i.blocking ? "block" : "advice";
                  const fix = FIX[i.id];
                  return (
                    <li key={i.id} className={`check-list__${kind}`}>
                      <span className="check-list__text">
                        <Icon name={i.ok ? "check" : "alert"} />
                        <span>
                          <strong>{i.ok ? "Done" : i.blocking ? "Needs fixing" : "Optional"}</strong>
                          <span className="hint" style={{ display: "block", marginTop: 0 }}>{i.message}</span>
                        </span>
                      </span>
                      {!i.ok && fix && <Link className="btn btn-secondary btn-sm" to={`/dashboard/t/${t.id}?step=${fix.step}`}>{fix.label}</Link>}
                    </li>
                  );
                })}
              </ul>
              {error && <Alert kind="error" title="Could not publish">{error}</Alert>}
              <div className="cluster">
                <button className="btn btn-primary btn-lg" onClick={() => setConfirm(true)} disabled={!r.ok || busy || !data.canManage}>Publish tournament</button>
                {!r.ok && <span className="text-small muted">Fix the items marked "Needs fixing" to enable publishing.</span>}
                <button className="btn btn-secondary" onClick={() => void state.reload()}>Check again</button>
              </div>
            </>
          )}
        </Async>
      </Card>
      <ConfirmDialog open={confirm} title="Publish this tournament?" confirmLabel="Publish now" busy={busy} onCancel={() => setConfirm(false)} onConfirm={publish}>
        Publishing makes the tournament public and locks the governance settings (the committee members, quorum and voting rules). You can still add matches and amend the rulebook afterwards through committee approval.
      </ConfirmDialog>
    </div>
  );
}
