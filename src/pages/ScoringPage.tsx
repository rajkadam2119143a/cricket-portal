import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Scoreboard } from "../components/live/Scoreboard";
import { CompletionPanel } from "../components/scoring/CompletionPanel";
import { Console } from "../components/scoring/Console";
import { CorrectionDialog } from "../components/scoring/CorrectionDialog";
import { InningsStartPanel } from "../components/scoring/InningsStartPanel";
import { ProblemsDialog } from "../components/scoring/ProblemsDialog";
import { RulesPanel } from "../components/scoring/RulesPanel";
import { SetupPanel } from "../components/scoring/SetupPanel";
import { UndoDialog } from "../components/scoring/UndoDialog";
import {
  cap,
  scoreText,
  useStableCallback,
  type Act,
  type ActRequest,
  type ActResult,
  type AppendResult,
  type ManageData,
  type Names,
} from "../components/scoring/shared";
import { Alert, Card, ConfirmDialog, ErrorState, Icon, Loading, PageHead, SaveState } from "../components/ui";
import { usePoll } from "../hooks/usePoll";
import { ApiFail, api, errMsg, newKey } from "../lib/api";
import { fmtDateTime, playerIndex, playerName, teamIndex } from "../lib/format";
import "../styles/scoring.css";

interface Attempt {
  key: string;
  expectedVersion: number;
  req: ActRequest;
}
interface Failed {
  attempt: Attempt;
  message: string;
  retryable: boolean;
}
type Dlg = null | "undo" | "correct" | "end" | "problems";

const STALE_TEXT = "Another device changed the score, so your last action was not saved. This screen now shows the latest score. Check it, then enter the ball again.";

/** Scorekeeper console for one match (route /dashboard/score/:id). */
export default function ScoringPage() {
  const { id = "" } = useParams();
  const [data, setData] = useState<ManageData | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const versionRef = useRef(0);
  const busyRef = useRef(false);
  const focusKey = useRef<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncErr, setSyncErr] = useState<string | null>(null);
  const [save, setSave] = useState<"idle" | "pending" | "saved" | "error">("idle");
  const [failed, setFailed] = useState<Failed | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [incoming, setIncoming] = useState<ManageData | null>(null);
  const [announce, setAnnounce] = useState("");
  const [epoch, setEpoch] = useState(0);
  const [dlg, setDlg] = useState<Dlg>(null);
  const [endErr, setEndErr] = useState<string | null>(null);

  const commit = useCallback((d: ManageData) => {
    versionRef.current = d.snapshot.version;
    setData(d);
  }, []);

  /** GET /manage; if a minimum version is known, wait briefly until the server has caught up to it. */
  const fetchManage = useCallback(
    async (minVersion = 0): Promise<ManageData> => {
      for (let i = 0; i < 3; i++) {
        const d = await api.get<ManageData>(`/matches/${id}/manage`);
        if (d.snapshot.version >= minVersion) return d;
        await new Promise((r) => setTimeout(r, 500));
      }
      throw new Error("The latest score has not reached this screen yet. Press Reload score.");
    },
    [id],
  );

  const loadInitial = useCallback(() => {
    setLoadErr(null);
    fetchManage()
      .then(commit)
      .catch((e) => setLoadErr(errMsg(e)));
  }, [fetchManage, commit]);
  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  /** After an accepted action: fetch the full state (batters used, bowler quotas...) before the pad is used again. */
  const sync = useCallback(
    async (minVersion: number) => {
      setSyncing(true);
      setSyncErr(null);
      try {
        commit(await fetchManage(minVersion));
      } catch (e) {
        setSyncErr(errMsg(e));
      } finally {
        setSyncing(false);
      }
    },
    [fetchManage, commit],
  );

  /** Replace everything on screen with the server's latest. Used for stale-version recovery and manual reload. */
  const reloadLatest = useCallback(async () => {
    setSyncing(true);
    setSyncErr(null);
    try {
      commit(await fetchManage());
      setIncoming(null);
      setFailed(null);
      setEpoch((n) => n + 1);
      setDlg(null);
    } catch (e) {
      setSyncErr(errMsg(e));
    } finally {
      setSyncing(false);
    }
  }, [fetchManage, commit]);

  const runAttempt = async (a: Attempt): Promise<ActResult> => {
    if (busyRef.current) return { ok: false, retryable: false, message: "Still saving the previous action. Wait a moment and try again." };
    busyRef.current = true;
    setBusy(true);
    setSave("pending");
    setFailed(null);
    setNotice(null);
    focusKey.current = a.req.focusKey;
    const ev = a.req.event;
    try {
      const res =
        ev.eventType === "undo"
          ? await api.post<AppendResult>(`/matches/${id}/events/${ev.targetEventId}/undo`, { expectedVersion: a.expectedVersion, idempotencyKey: a.key, reason: ev.reason })
          : await api.post<AppendResult>(`/matches/${id}/events`, { expectedVersion: a.expectedVersion, idempotencyKey: a.key, event: ev, ...(a.req.overrideReason ? { overrideReason: a.req.overrideReason } : {}) });
      versionRef.current = res.version;
      // The score on screen comes from the server's response only.
      setData((prev) => (prev ? { ...prev, progress: res.progress, snapshot: { ...prev.snapshot, version: res.version, view: res.view } } : prev));
      let what = a.req.label;
      if (ev.eventType === "delivery" && !res.duplicate) {
        const last = res.view.recent[res.view.recent.length - 1];
        if (last) what = cap(last.description);
      }
      const st = scoreText(res.view);
      setAnnounce(`${what}. ${st ? `${st}. ` : ""}${res.progress.phase !== "in_progress" && res.view.inningsStatusText ? `${res.view.inningsStatusText}.` : ""}`.trim());
      setSave("saved");
      busyRef.current = false;
      setBusy(false);
      void sync(res.version);
      return { ok: true };
    } catch (e) {
      busyRef.current = false;
      setBusy(false);
      setSave("error");
      if (e instanceof ApiFail && e.code === "STALE_VERSION") {
        setNotice(STALE_TEXT);
        setAnnounce(STALE_TEXT);
        await reloadLatest();
        return { ok: false, retryable: false, message: STALE_TEXT };
      }
      const retryable = !(e instanceof ApiFail) || e.status === 0 || e.status >= 500;
      const message = errMsg(e);
      setFailed({ attempt: a, message, retryable });
      setAnnounce(`Not saved. ${message}`);
      return { ok: false, retryable, message };
    }
  };
  const runRef = useRef(runAttempt);
  runRef.current = runAttempt;
  const act: Act = useStableCallback((req: ActRequest) => runRef.current({ key: newKey(), expectedVersion: versionRef.current, req }));
  const retry = () => failed && void runAttempt(failed.attempt);

  /* Focus: after a save has fully refreshed, put focus back on the control that was used. */
  const wasActive = useRef(false);
  useEffect(() => {
    const active = busy || syncing;
    if (wasActive.current && !active && focusKey.current !== undefined) {
      const k = focusKey.current;
      focusKey.current = undefined;
      const t = setTimeout(() => {
        const el = document.querySelector<HTMLElement>(`[data-pad="${k}"]:not(:disabled)`) ?? document.getElementById("next-bowler-h") ?? document.getElementById("scoring-focus");
        el?.focus();
      }, 80);
      wasActive.current = active;
      return () => clearTimeout(t);
    }
    wasActive.current = active;
  }, [busy, syncing]);

  /* Detect changes made on another device while this screen is idle. */
  usePoll(
    async () => {
      if (busyRef.current) return;
      const d = await api.get<ManageData>(`/matches/${id}/manage`);
      if (busyRef.current || d.snapshot.version <= versionRef.current) return;
      if (d.permissions.canScore) setIncoming(d);
      else commit(d);
    },
    8000,
    !!data && !busy && !syncing && !incoming && !failed?.retryable,
  );

  const closeDlg = useStableCallback(() => setDlg(null));
  const cancelEnd = useStableCallback(() => {
    setDlg(null);
    setEndErr(null);
  });

  if (loadErr && !data) return <ErrorState message={loadErr} retry={loadInitial} />;
  if (!data) return <Loading label="Loading the match..." />;

  const { match, progress, snapshot, permissions } = data;
  const teams = teamIndex(data.teams);
  const players = playerIndex(data.teams);
  const names: Names = (pid) => playerName(players, pid);
  const teamName = (tid: string | null) => (tid ? (teams[tid]?.name ?? "Team") : "-");
  const canScore = permissions.canScore;
  const closed = ["abandoned", "postponed", "cancelled"].includes(match.status);
  const finished = match.status === "completed" || match.status === "result_pending";
  const started = snapshot.version > 0;
  const ready = canScore && !busy && !syncing && !syncErr && !incoming && !failed?.retryable && !closed && !finished;
  const phase = progress.phase;

  return (
    <div className="scoring-page stack-lg">
      <PageHead
        title={`${teamName(match.teamAId)} v ${teamName(match.teamBId)}`}
        subtitle={`${data.tournament.name} - ${match.venue} - ${fmtDateTime(match.scheduledAt, data.tournament.timezone)}`}
        actions={
          <>
            <Link className="btn btn-secondary" to={`/dashboard/t/${data.tournament.id}`}>Back to tournament</Link>
            <Link className="btn btn-secondary" to={`/m/${match.id}`}><Icon name="link" />Public match page</Link>
          </>
        }
      />
      <h2 id="scoring-focus" tabIndex={-1} className="sr-only">Match scoring</h2>

      {(notice || incoming || failed || syncErr || !canScore) && (
        <div className="stack-sm">
          {!canScore && <Alert kind="info" title="View only">You are not the assigned scorekeeper or organizer for this match, so scoring buttons are hidden.</Alert>}
          {notice && (
            <Alert kind="warning" title="The score was changed on another device">
              {notice}
              <p style={{ margin: "var(--space-sm) 0 0" }}><button type="button" className="btn btn-secondary btn-sm" onClick={() => setNotice(null)}>I have checked the score</button></p>
            </Alert>
          )}
          {incoming && (
            <Alert kind="warning" title="Another device changed the score">
              The score here is out of date, so scoring is paused to stop a ball being entered on the wrong score.
              <p style={{ margin: "var(--space-sm) 0 0" }}>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void reloadLatest()}>Show the latest score</button>
              </p>
            </Alert>
          )}
          {failed && (
            <Alert kind="error" title="Not saved">
              {failed.message}
              {failed.retryable ? (
                <>
                  <p style={{ margin: "var(--space-sm) 0 0" }}>Nothing has been lost. Press Retry to send the same action again - it cannot be counted twice. If you are not sure, reload the score to check.</p>
                  <p className="cluster" style={{ margin: "var(--space-sm) 0 0" }}>
                    <button type="button" className="btn btn-primary btn-sm" onClick={retry} disabled={busy}>Retry</button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void reloadLatest()} disabled={busy}>Reload score instead</button>
                  </p>
                </>
              ) : (
                <p style={{ margin: "var(--space-sm) 0 0" }}><button type="button" className="btn btn-secondary btn-sm" onClick={() => setFailed(null)}>Dismiss</button></p>
              )}
            </Alert>
          )}
          {syncErr && (
            <Alert kind="warning" title="Could not refresh the score">
              {syncErr}
              <p style={{ margin: "var(--space-sm) 0 0" }}><button type="button" className="btn btn-primary btn-sm" onClick={() => void reloadLatest()} disabled={syncing}>Reload score</button></p>
            </Alert>
          )}
        </div>
      )}

      <Scoreboard view={snapshot.view} teams={teams} players={players} status={match.status} updatedAt={snapshot.updatedAt} />

      {closed && <Alert kind="warning" title={`This match is ${match.status}`}>Scoring is closed. The committee decides any result.</Alert>}

      {!closed && finished && <CompletionPanel data={data} canScore={canScore} onRefresh={reloadLatest} />}

      {!closed && !finished && canScore && (
        <>
          {phase === "needs_toss" && <SetupPanel data={data} onSaved={reloadLatest} />}
          {(phase === "awaiting_innings_start" || phase === "innings_break") && <InningsStartPanel key={`${epoch}-${progress.nextSpec?.index}`} data={data} act={act} ready={ready} names={names} teamName={teamName} />}
          {phase === "awaiting_innings_start" && !started && (
            <details className="how">
              <summary>Change the toss or playing XIs</summary>
              <SetupPanel data={data} onSaved={reloadLatest} />
            </details>
          )}
          {phase === "in_progress" && <Console key={epoch} data={data} ready={ready} act={act} names={names} teamName={teamName} />}
          {phase === "ready_to_complete" && <CompletionPanel data={data} canScore={canScore} onRefresh={reloadLatest} />}
        </>
      )}

      {canScore && !closed && (
        <Card title="More actions">
          <div className="cluster">
            {phase === "in_progress" && !finished && (
              <button type="button" className="btn btn-secondary" disabled={!ready} onClick={() => setDlg("end")}>End innings early</button>
            )}
            {permissions.isOrganizer && started && (
              <button type="button" className="btn btn-secondary" disabled={busy || syncing || !!incoming} onClick={() => setDlg("correct")}>Correct an earlier ball</button>
            )}
            {!finished && <button type="button" className="btn btn-secondary" onClick={() => setDlg("problems")}>Match problems</button>}
          </div>
          <p className="hint" style={{ marginBottom: 0 }}>Rain, a team not turning up or a dispute? Use "Match problems" to ask the committee to decide.</p>
        </Card>
      )}

      <RulesPanel data={data} />

      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announce}</div>

      {canScore && !closed && (
        <div className="sticky-bar scoring-bar">
          <div className="cluster cluster--between">
            <div className="cluster">
              <SaveState state={save} />
              {failed?.retryable && <button type="button" className="btn btn-primary btn-sm" onClick={retry} disabled={busy}>Retry</button>}
              {syncing && <span className="text-small muted">Updating the score...</span>}
            </div>
            {started && (!finished || permissions.isOrganizer) && (
              <button type="button" className="btn btn-secondary" disabled={!ready && !(finished && permissions.isOrganizer && !busy)} onClick={() => setDlg("undo")}>
                <Icon name="undo" />
                Undo last ball
              </button>
            )}
          </div>
        </div>
      )}

      <UndoDialog open={dlg === "undo"} onClose={closeDlg} data={data} act={act} names={names} />
      <CorrectionDialog open={dlg === "correct"} onClose={closeDlg} data={data} act={act} names={names} />
      <ProblemsDialog open={dlg === "problems"} onClose={closeDlg} data={data} />
      <ConfirmDialog
        open={dlg === "end"}
        title="End this innings early?"
        confirmLabel="End innings"
        busy={busy}
        reasonLabel="Reason for ending the innings"
        onCancel={cancelEnd}
        onConfirm={async (reason) => {
          setEndErr(null);
          const r = await act({ event: { eventType: "innings_end", reason }, label: "Innings ended early", focusKey: "end" });
          if (r.ok || r.retryable) setDlg(null);
          else setEndErr(r.message);
        }}
      >
        <p style={{ marginTop: 0 }}>The innings stops now at the current score. Use this only for something like bad light or an agreed early finish.</p>
        {endErr && <Alert kind="error">{endErr}</Alert>}
      </ConfirmDialog>
    </div>
  );
}
