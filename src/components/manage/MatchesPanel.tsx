import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Alert, Card, Empty, Icon, SelectField, StatusTag, useToast } from "../ui";
import { api, errMsg } from "../../lib/api";
import type { Fixture } from "../../lib/domain";
import { fmtDateTime, STAGE_TEXT, teamIndex } from "../../lib/format";
import type { PanelProps } from "../../lib/manageTypes";
import { isLocked, LockedBanner, useUsers } from "./shared";

const DONE: Fixture["status"][] = ["completed", "abandoned", "cancelled"];
type Filter = "all" | "upcoming" | "live" | "attention" | "done";

export default function MatchesPanel({ data, reload }: PanelProps) {
  const t = data.tournament;
  const toast = useToast();
  const { users } = useUsers();
  const locked = isLocked(t) || !data.canManage;
  const tidx = useMemo(() => teamIndex(data.teams), [data.teams]);
  const [filter, setFilter] = useState<Filter>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const scorekeepers = users.filter((u) => u.role === "scorekeeper");

  const sorted = useMemo(() => [...data.fixtures].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)), [data.fixtures]);
  const shown = sorted.filter((f) =>
    filter === "all" ? true
    : filter === "upcoming" ? ["scheduled", "toss_pending", "postponed"].includes(f.status)
    : filter === "live" ? ["live", "innings_break"].includes(f.status)
    : filter === "attention" ? f.status === "result_pending" || (!f.scorekeeperId && !DONE.includes(f.status))
    : DONE.includes(f.status),
  );
  const pending = data.fixtures.filter((f) => f.status === "result_pending").length;
  const live = data.fixtures.filter((f) => f.status === "live" || f.status === "innings_break").length;
  const unassigned = data.fixtures.filter((f) => !f.scorekeeperId && !DONE.includes(f.status)).length;
  const completed = data.fixtures.filter((f) => f.status === "completed").length;

  const assign = async (f: Fixture, scorekeeperId: string) => {
    setBusyId(f.id);
    try {
      await api.patch(`/tournaments/${t.id}/fixtures/${f.id}`, { scorekeeperId: scorekeeperId || null });
      toast("Scorekeeper updated.", "success");
      await reload();
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusyId(null);
    }
  };

  const nm = (id: string) => tidx[id]?.name ?? "Unknown team";
  const scoreLabel = (f: Fixture) => (f.status === "scheduled" || f.status === "toss_pending" ? "Start scoring" : f.status === "live" || f.status === "innings_break" ? "Continue scoring" : "Open scoring");

  return (
    <div className="stack">
      <LockedBanner tournament={t} />
      <div className="grid grid-4">
        <Card flat><div className="muted text-small">Matches</div><div className="team-head__title">{data.fixtures.length}</div></Card>
        <Card flat><div className="muted text-small">Live now</div><div className="team-head__title">{live}</div></Card>
        <Card flat><div className="muted text-small">Completed</div><div className="team-head__title">{completed}</div></Card>
        <Card flat><div className="muted text-small">Without a scorekeeper</div><div className="team-head__title">{unassigned}</div></Card>
      </div>

      {pending > 0 && (
        <Alert kind="warning" title={`${pending} result(s) waiting for the committee`}>
          These matches are finished but the committee must rule on them before the result counts. <Link to={{ search: "?tab=cases" }}>Open the Cases tab</Link>.
        </Alert>
      )}

      <Card
        title="Matches"
        actions={
          <div style={{ minWidth: "calc(var(--space-xxxl) * 3)" }}>
            <SelectField label="Show" value={filter} onChange={(v) => setFilter(v as Filter)} options={[{ value: "all", label: "All matches" }, { value: "upcoming", label: "Upcoming" }, { value: "live", label: "Live" }, { value: "attention", label: "Needs attention" }, { value: "done", label: "Finished" }]} />
          </div>
        }
      >
        {data.fixtures.length === 0 ? (
          <Empty title="No matches yet" action={!locked ? <Link className="btn btn-primary" to={{ search: "?tab=fixtures" }}>Create fixtures</Link> : undefined}>Create fixtures in the Fixtures tab and they will appear here.</Empty>
        ) : shown.length === 0 ? (
          <p className="muted">No matches in this view.</p>
        ) : (
          <div className="table-wrap">
            <table className="stackable">
              <thead><tr><th>Date and time</th><th>Match</th><th>Venue</th><th>Scorekeeper</th><th>Status</th><th>Links</th></tr></thead>
              <tbody>
                {shown.map((f) => {
                  const matchId = `${t.id}_${f.id}`;
                  const options = [...scorekeepers];
                  if (f.scorekeeperId && !options.some((u) => u.id === f.scorekeeperId)) options.unshift({ id: f.scorekeeperId, name: f.scorekeeperName ?? "Current scorekeeper", email: "", role: "scorekeeper" });
                  return (
                    <tr key={f.id}>
                      <td data-label="When" className="cell-title nowrap">{fmtDateTime(f.scheduledAt, t.timezone)}</td>
                      <td data-label="Match">{nm(f.teamAId)} v {nm(f.teamBId)}<div className="muted text-caption">{STAGE_TEXT[f.stage] ?? f.stage}{f.round ? `, ${f.round}` : ""}</div></td>
                      <td data-label="Venue">{f.venue || "-"}</td>
                      <td data-label="Scorekeeper">
                        {locked ? (f.scorekeeperName ?? "Not assigned") : (
                          <select className="inline-select" aria-label={`Scorekeeper for ${nm(f.teamAId)} v ${nm(f.teamBId)}`} value={f.scorekeeperId ?? ""} disabled={busyId === f.id} onChange={(e) => void assign(f, e.target.value)}>
                            <option value="">Not assigned</option>
                            {options.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                          </select>
                        )}
                      </td>
                      <td data-label="Status">
                        <StatusTag status={f.status} />
                        {f.status === "result_pending" && <div className="text-caption"><Link to={{ search: "?tab=cases" }}>Result pending committee</Link></div>}
                        {f.resultSummary && <div className="text-caption muted">{f.resultSummary}</div>}
                      </td>
                      <td data-label="Links">
                        <span className="row-actions">
                          {!DONE.includes(f.status) || f.status === "completed" ? <Link className="btn btn-primary btn-sm" to={`/dashboard/score/${matchId}`}>{scoreLabel(f)}</Link> : null}
                          <Link className="btn btn-secondary btn-sm" to={`/m/${matchId}`}><Icon name="link" />Public page</Link>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
