import { useMemo } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { FixtureRow, FixturesList, matchIdOf } from "../components/public/FixturesList";
import { Leaderboards } from "../components/public/Leaderboards";
import { LiveMatches } from "../components/public/LiveMatches";
import { TournamentStatusTag } from "../components/public/MatchCards";
import { PlacementsView } from "../components/public/PlacementsView";
import { RulesView } from "../components/public/RulesView";
import { StandingsView } from "../components/public/StandingsView";
import { TeamsView } from "../components/public/TeamsView";
import type { TournamentResponse } from "../components/public/types";
import { Alert, Async, Card, CopyLink, Empty, PageHead, TabPanel, Tabs } from "../components/ui";
import { useLoad } from "../hooks/useLoad";
import { usePoll } from "../hooks/usePoll";
import { api } from "../lib/api";
import { fmtDate, playerIndex, teamIndex, tournamentUrl } from "../lib/format";
import "../styles/public.css";

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "fixtures", label: "Fixtures" },
  { key: "live", label: "Live" },
  { key: "table", label: "Points table" },
  { key: "teams", label: "Teams" },
  { key: "stats", label: "Player stats" },
  { key: "rules", label: "Rules" },
] as const;
type TabKey = (typeof TABS)[number]["key"];
const isTab = (v: string | null): v is TabKey => TABS.some((t) => t.key === v);

const RETENTION: Record<string, string> = { "90d": "90 days", "1y": "1 year", "3y": "3 years", indefinite: "no time limit" };

function archiveText(t: TournamentResponse["tournament"]): string {
  const r = t.retention;
  if (t.status === "archived") {
    return `Archived${r.archivedAt ? ` on ${fmtDate(r.archivedAt, t.timezone)}` : ""}. ${r.expiresAt ? `Available to view until ${fmtDate(r.expiresAt, t.timezone)}.` : "Kept permanently."}`;
  }
  if (r.expiresAt) return `Not archived yet. Will be available to view until ${fmtDate(r.expiresAt, t.timezone)}.`;
  return `Not archived yet. After the tournament it is kept for ${RETENTION[r.policy] ?? r.policy}.`;
}

export default function TournamentPage() {
  const { ref = "" } = useParams();
  const state = useLoad(() => api.get<TournamentResponse>(`/public/tournaments/${encodeURIComponent(ref)}`), [ref]);
  const [sp, setSp] = useSearchParams();
  const tab: TabKey = isTab(sp.get("tab")) ? (sp.get("tab") as TabKey) : "overview";
  const running = state.data ? ["published", "in_progress"].includes(state.data.tournament.status) : false;
  usePoll(() => state.reload(), tab === "live" ? 8000 : 30000, running);

  return (
    <Async state={state}>
      {(d) => (
        <TournamentView
          d={d}
          tab={tab}
          setTab={(k) => setSp((o) => { const n = new URLSearchParams(o); n.set("tab", k); return n; }, { replace: true })}
          stale={!!state.error}
        />
      )}
    </Async>
  );
}

function TournamentView({ d, tab, setTab, stale }: { d: TournamentResponse; tab: TabKey; setTab: (k: TabKey) => void; stale: boolean }) {
  const t = d.tournament;
  const tz = t.timezone;
  const teams = useMemo(() => teamIndex(d.teams), [d.teams]);
  const players = useMemo(() => playerIndex(d.teams), [d.teams]);
  const liveCount = d.fixtures.filter((f) => ["live", "innings_break"].includes(f.status)).length;
  const tabs = TABS.map((x) => ({ key: x.key, label: x.key === "live" && liveCount ? `Live (${liveCount})` : x.label }));
  const matchLink = (matchId: string) => {
    const f = d.fixtures.find((x) => matchIdOf(t.id, x) === matchId);
    return { to: `/m/${matchId}`, label: f ? `${teams[f.teamAId]?.name ?? "Team"} vs ${teams[f.teamBId]?.name ?? "Team"}` : "Match" };
  };

  return (
    <div className="stack-lg">
      <PageHead
        title={t.name}
        subtitle={[t.season, t.location].filter(Boolean).join(" - ")}
        actions={<CopyLink url={tournamentUrl(t.slug)} label="Copy link" />}
      />
      {stale && (
        <Alert kind="warning" title="Could not refresh">
          <p style={{ margin: 0 }}>We are showing the last information we received. We will keep trying.</p>
        </Alert>
      )}
      <section className="card" aria-label="Tournament details">
        <div className="cluster" style={{ marginBottom: "var(--space-sm)" }}>
          <TournamentStatusTag status={t.status} />
        </div>
        {t.description && <p>{t.description}</p>}
        <dl className="kv pub-kv">
          <dt>Dates</dt>
          <dd>{fmtDate(t.startDate, tz)} to {fmtDate(t.endDate, tz)}</dd>
          <dt>Location</dt>
          <dd>{t.location || "-"}</dd>
          <dt>Grounds</dt>
          <dd>{t.venues.length ? t.venues.join(", ") : "To be announced"}</dd>
          <dt>Organizer</dt>
          <dd>{t.organizerName || "-"}</dd>
          <dt>Times shown in</dt>
          <dd>{tz.replaceAll("_", " ")}</dd>
          <dt>Archive</dt>
          <dd>{archiveText(t)}</dd>
        </dl>
      </section>

      <div>
        <Tabs tabs={tabs} active={tab} onChange={setTab} label="Tournament sections" />
        <TabPanel id={tab}>
          {tab === "overview" && <Overview d={d} teams={teams} setTab={setTab} />}
          {tab === "fixtures" && (
            <section className="stack" aria-labelledby="fx-h">
              <h2 id="fx-h">Fixtures and results</h2>
              <FixturesList fixtures={d.fixtures} teams={teams} tid={t.id} tz={tz} />
            </section>
          )}
          {tab === "live" && <LiveMatches tid={t.id} fixtures={d.fixtures} tz={tz} teams={teams} />}
          {tab === "table" && (
            <section className="stack" aria-labelledby="pt-h">
              <h2 id="pt-h">Points table</h2>
              <StandingsView overall={d.derived?.standings} groups={d.derived?.groupStandings ?? []} teams={teams} />
            </section>
          )}
          {tab === "teams" && (
            <section className="stack" aria-labelledby="tm-h">
              <h2 id="tm-h">Teams and players</h2>
              <TeamsView teams={d.teams} />
            </section>
          )}
          {tab === "stats" && (
            <section className="stack" aria-labelledby="st-h">
              <h2 id="st-h">Player statistics</h2>
              <Leaderboards stats={d.derived?.stats} teams={teams} players={players} matchLink={matchLink} />
            </section>
          )}
          {tab === "rules" && <RulesView rules={d.rules} committee={d.committee} tz={tz} />}
        </TabPanel>
      </div>
    </div>
  );
}

function Overview({ d, teams, setTab }: { d: TournamentResponse; teams: Record<string, TournamentResponse["teams"][number]>; setTab: (k: TabKey) => void }) {
  const t = d.tournament;
  const finished = d.fixtures.filter((f) => ["completed", "abandoned"].includes(f.status)).sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt)).slice(0, 4);
  const next = d.fixtures.filter((f) => f.status === "scheduled").sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)).slice(0, 3);
  const live = d.fixtures.filter((f) => ["live", "innings_break"].includes(f.status));
  const name = (id: string | null) => (id ? (teams[id]?.name ?? "Team") : "-");
  const rulingMatch = (matchId: string) => {
    const f = d.fixtures.find((x) => matchIdOf(t.id, x) === matchId);
    return f ? `${name(f.teamAId)} vs ${name(f.teamBId)}` : "Match";
  };
  return (
    <div className="stack-lg">
      {d.openCases > 0 && (
        <Alert kind="info" title="Committee decisions pending">
          <p style={{ margin: 0 }}>
            The rules committee is still looking at {d.openCases} case{d.openCases === 1 ? "" : "s"}. Results, tables and awards could change once they are decided.
          </p>
        </Alert>
      )}
      {live.length > 0 && (
        <Alert kind="success" title={`${live.length} match${live.length === 1 ? " is" : "es are"} live now`}>
          <button className="btn-link" onClick={() => setTab("live")}>Watch live scores</button>
        </Alert>
      )}
      {d.derived ? <PlacementsView placements={d.derived.placements} teams={teams} /> : <PlacementsView placements={undefined} teams={teams} />}

      <section className="stack" aria-labelledby="lr-h">
        <h2 id="lr-h">Latest results</h2>
        {finished.length ? (
          <div className="pub-grid">{finished.map((f) => <FixtureRow key={f.id} f={f} teams={teams} tid={t.id} tz={t.timezone} />)}</div>
        ) : (
          <Empty title="No results yet">Results will appear here as matches finish.</Empty>
        )}
        {finished.length > 0 && <div><button className="btn btn-secondary btn-sm" onClick={() => setTab("fixtures")}>See all fixtures</button></div>}
      </section>

      {next.length > 0 && (
        <section className="stack" aria-labelledby="nx-h">
          <h2 id="nx-h">Coming up</h2>
          <div className="pub-grid">{next.map((f) => <FixtureRow key={f.id} f={f} teams={teams} tid={t.id} tz={t.timezone} />)}</div>
        </section>
      )}

      <section className="stack" aria-labelledby="rl-h">
        <h2 id="rl-h">Committee rulings</h2>
        {d.rulings.length ? (
          <Card>
            <ul className="list-plain">
              {d.rulings.map((r, i) => (
                <li key={`${r.matchId}-${i}`} className="rulings">
                  <b><Link to={`/m/${r.matchId}`}>{rulingMatch(r.matchId)}</Link></b>: {r.outcomeLabel}
                  {r.teamId ? ` (${name(r.teamId)})` : ""}
                  {r.reason && <span className="muted"> - {r.reason}</span>}
                  {r.ruleRef && <span className="text-caption muted" style={{ display: "block" }}>Rule: {r.ruleRef}</span>}
                </li>
              ))}
            </ul>
          </Card>
        ) : (
          <p className="muted" style={{ margin: 0 }}>The committee has not needed to make any rulings so far.</p>
        )}
      </section>
    </div>
  );
}
