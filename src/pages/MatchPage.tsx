import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Scoreboard } from "../components/live/Scoreboard";
import { PotmCard, ResultCard } from "../components/public/MatchResult";
import { ScorecardView } from "../components/public/ScorecardView";
import { versus } from "../components/public/MatchCards";
import { ACTIVE_STATUSES, type LiveResponse, type ScorecardResponse } from "../components/public/types";
import { Alert, Async, Card, CopyLink, Empty, Loading, PageHead, StatusTag } from "../components/ui";
import { useLoad, type Loaded } from "../hooks/useLoad";
import { usePoll } from "../hooks/usePoll";
import { api } from "../lib/api";
import { STAGE_TEXT, fmtDateTime, playerIndex, teamIndex } from "../lib/format";
import "../styles/public.css";

export default function MatchPage() {
  const { id = "" } = useParams();
  const live = useLoad(() => api.get<LiveResponse>(`/matches/${encodeURIComponent(id)}/live`), [id]);
  const card = useLoad(() => api.get<ScorecardResponse>(`/matches/${encodeURIComponent(id)}/scorecard`), [id]);
  const status = live.data?.status ?? "";
  const active = !!live.data && ACTIVE_STATUSES.includes(status);

  usePoll(() => live.reload(), 4000, active);
  usePoll(() => card.reload(), 10000, active);

  // When the match moves to a new state, refresh the scorecard straight away (e.g. the final result).
  const prevStatus = useRef(status);
  useEffect(() => {
    if (prevStatus.current && prevStatus.current !== status) void card.reload();
    prevStatus.current = status;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  // "Last updated" = the last time a request succeeded.
  const [okAt, setOkAt] = useState<string | null>(null);
  useEffect(() => {
    if (live.data) setOkAt(new Date().toISOString());
  }, [live.data]);
  const stale = !!live.error && !!live.data;

  return (
    <Async state={live}>
      {(d) => <MatchBody d={d} card={card} active={active} stale={stale} okAt={okAt} />}
    </Async>
  );
}

function MatchBody({ d, card, active, stale, okAt }: { d: LiveResponse; card: Loaded<ScorecardResponse>; active: boolean; stale: boolean; okAt: string | null }) {
  const tz = d.tournament.timezone;
  const sc = card.data;
  const teams = useMemo(() => teamIndex(d.teams), [d.teams]);
  const players = useMemo(() => playerIndex([...d.teams, ...(sc?.teams ?? [])]), [d.teams, sc?.teams]);
  const [a, b] = d.teams;
  const title = versus(a, b);
  const toss = d.toss ? `${teams[d.toss.winnerTeamId]?.name ?? "A team"} won the toss and chose to ${d.toss.decision === "bat" ? "bat" : "bowl"} first.` : "The toss has not been held yet.";
  const official = d.official ?? sc?.official ?? null;
  const rulings = sc?.rulings ?? d.rulings;
  const lastTime = okAt ? new Date(okAt).toLocaleTimeString() : "-";

  return (
    <div className="stack-lg">
      <PageHead
        title={title}
        subtitle={[d.tournament.name, sc?.stage ? (STAGE_TEXT[sc.stage] ?? sc.stage) : "", fmtDateTime(d.scheduledAt, tz)].filter(Boolean).join(" - ")}
        actions={
          <>
            <Link className="btn btn-secondary btn-sm" to={`/t/${d.tournament.slug}`}>Back to tournament</Link>
            <CopyLink url={window.location.href} />
          </>
        }
      />

      {stale && (
        <Alert kind="warning" title="Connection problem">
          <p style={{ margin: 0 }}>
            We cannot refresh the score right now, so what you see may be out of date. Last updated at {lastTime}. We will keep trying automatically.
          </p>
        </Alert>
      )}

      {active ? (
        <>
          <Scoreboard view={d.view} teams={teams} players={players} status={d.status} updatedAt={okAt} stale={stale} />
          {d.status === "result_pending" && (
            <Alert kind="info" title="Waiting for the result">
              <p style={{ margin: 0 }}>The match is over and the result is waiting to be confirmed.</p>
            </Alert>
          )}
        </>
      ) : (
        <div className="cluster">
          <StatusTag status={d.status} />
          {official && <b>{official.summary}</b>}
          {(d.status === "postponed" || d.status === "cancelled") && <span>This match is {d.status}. Check the tournament page for any new date.</span>}
        </div>
      )}
      <p className="text-caption muted" style={{ margin: 0 }} role="status" aria-live="polite">
        {active ? `Updates automatically. Last updated ${lastTime}.` : `Last checked ${lastTime}.`}
      </p>

      <ResultCard official={official} calculated={sc?.calculated ?? null} rulings={rulings} status={d.status} pendingCase={d.pendingCase} />

      <Card title="Match details">
        <dl className="kv pub-kv">
          <dt>Status</dt>
          <dd><StatusTag status={d.status} /></dd>
          <dt>Date and time</dt>
          <dd>{fmtDateTime(d.scheduledAt, tz)}</dd>
          <dt>Venue</dt>
          <dd>{d.venue || "To be announced"}</dd>
          <dt>Overs</dt>
          <dd>{d.overs} per side</dd>
          <dt>Toss</dt>
          <dd>{toss}</dd>
          {sc?.officials.umpires && (
            <>
              <dt>Umpires</dt>
              <dd>{sc.officials.umpires}</dd>
            </>
          )}
          {sc?.officials.notes && (
            <>
              <dt>Notes</dt>
              <dd>{sc.officials.notes}</dd>
            </>
          )}
          {sc?.rulesVersion != null && (
            <>
              <dt>Rulebook</dt>
              <dd>Version {sc.rulesVersion}</dd>
            </>
          )}
        </dl>
      </Card>

      {sc?.potm && <PotmCard potm={sc.potm} players={players} teams={teams} />}

      {sc && sc.adjustments.length > 0 && (
        <Card title="Points adjustments">
          <ul className="list-plain">
            {sc.adjustments.map((x, i) => (
              <li key={i}>
                <b>{teams[x.teamId]?.name ?? "Team"}</b>: {x.points > 0 ? "+" : ""}{x.points} point{Math.abs(x.points) === 1 ? "" : "s"}{x.reason ? ` - ${x.reason}` : ""}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <section className="stack" aria-labelledby="sc-h">
        <h2 id="sc-h">Scorecard</h2>
        {card.loading && !sc ? (
          <Loading label="Loading scorecard..." />
        ) : card.error && !sc ? (
          <Alert kind="error" title="The scorecard did not load">
            <p style={{ margin: 0 }}>{card.error}</p>
            <button className="btn btn-secondary btn-sm" style={{ marginTop: "var(--space-sm)" }} onClick={() => void card.reload()}>Try again</button>
          </Alert>
        ) : sc ? (
          <>
            {card.error && <p className="text-small muted" role="status" style={{ margin: 0 }}>The scorecard could not be refreshed just now; showing the last version.</p>}
            <ScorecardView innings={sc.innings} teams={teams} players={players} xi={sc.xi} />
          </>
        ) : (
          <Empty title="No scorecard yet">The scorecard appears once the match starts.</Empty>
        )}
      </section>
    </div>
  );
}
