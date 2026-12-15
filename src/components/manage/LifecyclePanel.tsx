import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Alert, Card, ConfirmDialog, Icon, SelectField, TextField, useToast } from "../ui";
import { api, ApiFail, errMsg } from "../../lib/api";
import { useLoad } from "../../hooks/useLoad";
import { fmtDate, fmtDateTime, TOURNAMENT_STATUS_TEXT } from "../../lib/format";
import type { DerivedDoc, RetentionPolicy } from "../../lib/domain";
import type { PanelProps } from "../../lib/manageTypes";
import "../../styles/rules.css";

const POLICY_TEXT: Record<RetentionPolicy, string> = { "90d": "90 days", "1y": "1 year", "3y": "3 years", indefinite: "Keep indefinitely" };
const DAY = 86400_000;
const FINISHED = ["completed", "abandoned", "cancelled", "postponed"];

const NEXT_STEP: Record<string, string> = {
  draft: "Finish the setup steps and publish the tournament. Until then only you can see it.",
  published: "Matches have not started. When every match is finished and every committee case is closed, complete the tournament here.",
  in_progress: "Matches are being played. When every match is finished and every committee case is closed, complete the tournament here.",
  completed: "The tournament is finished and the champion is worked out from the results. Export your data, then archive it to lock the record.",
  archived: "The tournament is locked and read-only. You can export it, change how long it is kept, or reopen it from the archive.",
  deleted: "The tournament has been deleted. You can restore it until the recovery window ends.",
};

export default function LifecyclePanel({ data, reload }: PanelProps) {
  const t = data.tournament;
  const toast = useToast();
  const nav = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | "complete" | "archive" | "delete" | "restore">(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [policy, setPolicy] = useState<RetentionPolicy>(t.retention.policy);
  const [recovery, setRecovery] = useState(String(t.retention.recoveryDays));

  const idx = useMemo(() => Object.fromEntries(data.teams.map((x) => [x.id, x.name])), [data.teams]);
  const showResults = t.status === "completed" || t.status === "archived";
  const results = useLoad(async () => (showResults ? (await api.get<{ derived: DerivedDoc | null }>(`/public/tournaments/${t.slug}`)).derived : null), [t.slug, t.status]);

  if (!data.canManage) {
    return (
      <Alert kind="info" title="Organizers only">
        Completing, archiving, exporting and deleting a tournament can only be done by its organizer.
      </Alert>
    );
  }

  const unfinished = data.fixtures.filter((f) => !FINISHED.includes(f.status));
  const base = `/tournaments/${t.id}`;
  const run = async (key: string, fn: () => Promise<unknown>, ok: string, leave?: () => void) => {
    setBusy(key);
    try {
      await fn();
      toast(ok, "success");
      setDialog(null);
      if (leave) leave();
      else await reload();
    } catch (e) {
      if (e instanceof ApiFail && e.code === "NOT_FINISHED") {
        setProblems(Array.isArray(e.data.problems) ? (e.data.problems as string[]) : [e.message]);
        setDialog(null);
      } else {
        toast(errMsg(e), "error");
        setDialog(null);
      }
    } finally {
      setBusy(null);
    }
  };

  const expires = t.retention.expiresAt ?? null;
  const daysLeft = expires ? Math.ceil((Date.parse(expires) - Date.now()) / DAY) : null;
  const recoveryNum = Number(recovery);
  const recoveryOk = Number.isInteger(recoveryNum) && recoveryNum >= 1 && recoveryNum <= 365;
  const retentionChanged = policy !== t.retention.policy || recoveryNum !== t.retention.recoveryDays;
  const exportUrl = `/api/tournaments/${t.id}/export`;
  const placements = results.data?.placements;

  return (
    <div className="stack-lg rules">
      <Card title="Where this tournament is now">
        <p>
          <span className={`tag ${t.status === "completed" || t.status === "archived" ? "tag--done" : t.status === "deleted" ? "tag--danger" : t.status === "in_progress" ? "tag--live" : "tag--warn"}`}>
            <Icon name={t.status === "archived" ? "lock" : t.status === "completed" ? "trophy" : t.status === "deleted" ? "x" : "clock"} />
            {TOURNAMENT_STATUS_TEXT[t.status] ?? t.status}
          </span>
        </p>
        <p><strong>What to do next:</strong> {NEXT_STEP[t.status]}</p>
      </Card>

      {t.status === "deleted" && (
        <Card title="Restore this tournament">
          <p>
            It was deleted {fmtDateTime(t.retention.deletedAt, t.timezone)}.
            {t.retention.purgeAfter ? ` You can restore it until ${fmtDateTime(t.retention.purgeAfter, t.timezone)}; after that it is permanently removed.` : ""}
          </p>
          <button type="button" className="btn btn-primary" onClick={() => setDialog("restore")} disabled={!!busy || (!!t.retention.purgeAfter && Date.parse(t.retention.purgeAfter) < Date.now())}>Restore</button>
          <ConfirmDialog open={dialog === "restore"} title="Restore this tournament?" confirmLabel="Restore" busy={busy === "restore"} onCancel={() => setDialog(null)} onConfirm={() => void run("restore", () => api.post(`${base}/restore`, {}), "The tournament was restored.")}>
            <p>It returns to the state it was in before it was deleted.</p>
          </ConfirmDialog>
        </Card>
      )}

      {(t.status === "published" || t.status === "in_progress") && (
        <Card title="Complete the tournament">
          <p>Completing locks in the champion and final placements, which are worked out from the results. You cannot change fixtures afterwards.</p>
          {unfinished.length > 0 ? (
            <Alert kind="warning" title={<><Icon name="clock" /> {unfinished.length} {unfinished.length === 1 ? "match is" : "matches are"} not finished</>}>
              Finish, abandon or cancel them first. Any open committee cases also need a decision.
            </Alert>
          ) : (
            <p className="text-small text-muted">All fixtures are finished. The server also checks that no committee case is still open.</p>
          )}
          {problems.length > 0 && (
            <Alert kind="error" title="The tournament cannot be completed yet">
              <ul>
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
              Sort these out, then try again.
            </Alert>
          )}
          <button type="button" className="btn btn-primary" onClick={() => { setProblems([]); setDialog("complete"); }} disabled={!!busy}>Complete tournament</button>
          <ConfirmDialog open={dialog === "complete"} title="Complete this tournament?" confirmLabel="Complete tournament" busy={busy === "complete"} onCancel={() => setDialog(null)} onConfirm={() => void run("complete", () => api.post(`${base}/complete`, { confirm: true }), "The tournament is complete.")}>
            <p>Scoring and fixtures will be closed and the champion will be announced from the final standings. You can still archive it afterwards.</p>
          </ConfirmDialog>
        </Card>
      )}

      {showResults && (
        <Card title="Champion and final placements">
          {results.loading && !results.data ? (
            <p className="text-muted">Loading results...</p>
          ) : !placements ? (
            <p className="text-muted">Placements are not available yet. {results.error ?? ""}</p>
          ) : (
            <div className="stack">
              <p>
                <Icon name="trophy" /> <strong>{placements.champions.length ? `Champion${placements.champions.length > 1 ? "s" : ""}: ${placements.champions.map((id) => idx[id] ?? id).join(", ")}` : "No champion has been decided yet."}</strong>
                {placements.provisional && <span className="tag tag--warn"><Icon name="clock" />Provisional</span>}
              </p>
              <ol className="rules-list">
                {placements.placements.map((p) => (
                  <li key={`${p.position}-${p.teamIds.join()}`}>
                    <strong>{p.label}:</strong> {p.teamIds.map((id) => idx[id] ?? id).join(", ")} <span className="text-small text-muted">({p.basis})</span>
                  </li>
                ))}
              </ol>
              {placements.notes.map((n) => (
                <p key={n} className="text-small text-muted">{n}</p>
              ))}
              <p className="text-small text-muted">Placements are calculated from the results. Nobody picks them by hand.</p>
            </div>
          )}
        </Card>
      )}

      {t.status === "completed" && (
        <Card title="Archive">
          <p>Archiving makes the tournament read-only and saves an immutable archive package of everything: scorecards, ball-by-ball records, rulings and the audit log.</p>
          <button type="button" className="btn btn-secondary" onClick={() => setDialog("archive")} disabled={!!busy}>Archive tournament</button>
          <ConfirmDialog open={dialog === "archive"} title="Archive this tournament?" confirmLabel="Archive tournament" busy={busy === "archive"} onCancel={() => setDialog(null)} onConfirm={() => void run("archive", () => api.post(`${base}/archive`, { confirm: true }), "The tournament is archived.")}>
            <p>It becomes read-only and an immutable archive package is created. It is kept for the retention period you choose below, and you can reopen it from the archive later.</p>
          </ConfirmDialog>
        </Card>
      )}

      {t.status === "archived" && (
        <>
          {daysLeft !== null && daysLeft <= 30 && (
            <Alert kind="warning" title={<><Icon name="alert" /> {daysLeft > 0 ? `This archive expires in ${daysLeft} day${daysLeft === 1 ? "" : "s"}` : "This archive is due to be removed"}</>}>
              It will be moved to deleted on {fmtDate(expires, t.timezone)}. Extend the retention to keep it, or export your data first.
              <div className="cluster rules-section">
                <button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => void run("extend", () => api.post(`${base}/retention`, { policy: t.retention.policy, recoveryDays: t.retention.recoveryDays }), "Retention extended from today.")}>
                  Extend retention
                </button>
                <a className="btn btn-secondary" href={`${exportUrl}?format=json`} download>
                  <Icon name="download" />
                  Export
                </a>
              </div>
            </Alert>
          )}
          <Card title="Reopen from archive">
            <p>Reopening makes the tournament editable again (it returns to completed). Use it only to fix something; archive it again afterwards.</p>
            <button type="button" className="btn btn-secondary" onClick={() => setDialog("restore")} disabled={!!busy}>Reopen from archive</button>
            <ConfirmDialog open={dialog === "restore"} title="Reopen this tournament?" confirmLabel="Reopen from archive" busy={busy === "restore"} onCancel={() => setDialog(null)} onConfirm={() => void run("restore", () => api.post(`${base}/restore`, {}), "The tournament was reopened.")}>
              <p>The archive lock is removed and the tournament goes back to completed. You will need to archive it again to lock it.</p>
            </ConfirmDialog>
          </Card>
        </>
      )}

      {t.status !== "deleted" && (
        <>
          <Card title="Export your data">
            <p className="text-small text-muted">Downloads open straight from the server. The full export includes everything; the spreadsheets are for sharing.</p>
            <div className="cluster">
              <a className="btn btn-secondary" href={`${exportUrl}?format=json`} download><Icon name="download" />Everything (JSON)</a>
              <a className="btn btn-secondary" href={`${exportUrl}?format=csv&dataset=standings`} download><Icon name="download" />Standings (CSV)</a>
              <a className="btn btn-secondary" href={`${exportUrl}?format=csv&dataset=fixtures`} download><Icon name="download" />Fixtures (CSV)</a>
              <a className="btn btn-secondary" href={`${exportUrl}?format=csv&dataset=batting`} download><Icon name="download" />Batting (CSV)</a>
              <a className="btn btn-secondary" href={`${exportUrl}?format=csv&dataset=bowling`} download><Icon name="download" />Bowling (CSV)</a>
            </div>
          </Card>

          <Card title="Recalculate standings and awards">
            <p>Rebuilds the table, statistics and awards from the official results. It is safe to run any time; use it if something looks out of date.</p>
            <button type="button" className="btn btn-secondary" onClick={() => void run("recalc", () => api.post(`${base}/recalculate`, {}), "Standings and awards recalculated.")} disabled={!!busy}>
              {busy === "recalc" ? "Recalculating..." : "Recalculate standings and awards"}
            </button>
          </Card>

          <Card title="How long the archive is kept">
            <div className="stack">
              {t.status === "archived" ? (
                <p>
                  Archived on <strong>{fmtDate(t.retention.archivedAt, t.timezone)}</strong>.{" "}
                  {expires ? <>Expires on <strong>{fmtDate(expires, t.timezone)}</strong>.</> : "It is kept indefinitely."}
                </p>
              ) : (
                <p className="text-small text-muted">This applies from the day you archive the tournament.</p>
              )}
              <div className="field-row">
                <SelectField label="Keep the archive for" value={policy} onChange={(v) => setPolicy(v as RetentionPolicy)} options={(Object.keys(POLICY_TEXT) as RetentionPolicy[]).map((k) => ({ value: k, label: POLICY_TEXT[k] }))} hint="After this the archive is moved to deleted." />
                <TextField label="Recovery window (days)" type="number" inputMode="numeric" min={1} max={365} value={recovery} onChange={setRecovery} error={recoveryOk ? null : "Enter a whole number from 1 to 365."} hint="How long a deleted tournament can be restored before it is permanently removed." />
              </div>
              <div>
                <button type="button" className="btn btn-primary" disabled={!!busy || !recoveryOk || !retentionChanged} onClick={() => void run("retention", () => api.post(`${base}/retention`, { policy, recoveryDays: recoveryNum }), "Retention settings saved.")}>
                  Save retention settings
                </button>
              </div>
            </div>
          </Card>

          <Card title="Delete this tournament">
            <p>Deleting hides the tournament from everyone. It can be restored during the recovery window ({t.retention.recoveryDays} days); after that it is permanently removed and cannot be recovered.</p>
            <button type="button" className="btn btn-destructive" onClick={() => setDialog("delete")} disabled={!!busy}>Delete tournament</button>
            <ConfirmDialog
              open={dialog === "delete"}
              title="Delete this tournament?"
              confirmLabel="Delete tournament"
              destructive
              busy={busy === "delete"}
              requireText={t.name}
              reasonLabel="Why are you deleting it?"
              onCancel={() => setDialog(null)}
              onConfirm={(reason) => void run("delete", () => api.del(base, { confirmName: t.name, reason }), "The tournament was deleted. You can restore it during the recovery window.", () => nav("/dashboard"))}
            >
              <p>
                <strong>{t.name}</strong> will disappear from public pages. You can restore it for {t.retention.recoveryDays} days, then it is permanently removed.
              </p>
            </ConfirmDialog>
          </Card>
        </>
      )}
    </div>
  );
}
