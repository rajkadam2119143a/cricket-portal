import { Link } from "react-router-dom";
import type { Fixture } from "../../lib/domain";
import { useLoad } from "../../hooks/useLoad";
import { usePoll } from "../../hooks/usePoll";
import { api } from "../../lib/api";
import { fmtDateTime } from "../../lib/format";
import { Alert, Empty, Icon, StatusTag } from "../ui";
import { matchIdOf } from "./FixturesList";
import { MiniScore, stageLabel } from "./MatchCards";
import type { LiveResponse, PublicTeam } from "./types";

function LiveCard({ tid, f, tz, teams }: { tid: string; f: Fixture; tz: string; teams: Record<string, PublicTeam> }) {
  const id = matchIdOf(tid, f);
  const st = useLoad(() => api.get<LiveResponse>(`/matches/${id}/live`), [id]);
  usePoll(() => st.reload(), 5000);
  const a = teams[f.teamAId]?.name ?? "Team to be decided";
  const b = teams[f.teamBId]?.name ?? "Team to be decided";
  return (
    <Link to={`/m/${id}`} className="card card-link pub-card">
      <p className="text-caption muted" style={{ margin: 0 }}>{stageLabel(f)}{f.venue ? ` - ${f.venue}` : ""}</p>
      <h3 className="card__title" style={{ margin: 0 }}>{a} vs {b}</h3>
      <div className="cluster">
        <StatusTag status={st.data?.status ?? f.status} />
        <span className="text-small muted">Started {fmtDateTime(f.scheduledAt, tz)}</span>
      </div>
      <div aria-live="polite">
        {st.data ? <MiniScore view={st.data.view} teams={teams} /> : st.error ? <p className="muted text-small" style={{ margin: 0 }}>Score not available right now.</p> : <p className="muted text-small" style={{ margin: 0 }}>Loading score...</p>}
      </div>
      {st.error && st.data && <p className="text-caption muted" style={{ margin: 0 }}>Connection problem - showing the last score received.</p>}
      <span className="pub-card__more">Follow live <Icon name="chevron" /></span>
    </Link>
  );
}

export function LiveMatches({ tid, fixtures, tz, teams }: { tid: string; fixtures: Fixture[]; tz: string; teams: Record<string, PublicTeam> }) {
  const live = fixtures.filter((f) => ["live", "innings_break"].includes(f.status));
  const next = fixtures.filter((f) => f.status === "scheduled").sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0];
  return (
    <section className="stack" aria-labelledby="live-tab-h">
      <h2 id="live-tab-h">Live matches</h2>
      <p className="muted text-small" style={{ margin: 0 }}>Scores update by themselves every few seconds.</p>
      {live.length ? (
        <div className="pub-grid">{live.map((f) => <LiveCard key={f.id} tid={tid} f={f} tz={tz} teams={teams} />)}</div>
      ) : (
        <Empty title="No matches are live right now">
          {next ? `The next match is ${teams[next.teamAId]?.name ?? "to be decided"} vs ${teams[next.teamBId]?.name ?? "to be decided"} on ${fmtDateTime(next.scheduledAt, tz)}.` : "There are no matches coming up at the moment."}
        </Empty>
      )}
      {live.length === 0 && next && (
        <Alert kind="info">
          <Link to={`/m/${matchIdOf(tid, next)}`}>See details of the next match</Link>
        </Alert>
      )}
    </section>
  );
}
