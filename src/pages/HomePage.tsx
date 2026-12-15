import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { MatchCard, TournamentStatusTag } from "../components/public/MatchCards";
import type { HomeItem, HomeResponse } from "../components/public/types";
import { Alert, Async, Empty, PageHead, SelectField, TextField } from "../components/ui";
import { usePoll } from "../hooks/usePoll";
import { useLoad } from "../hooks/useLoad";
import { api } from "../lib/api";
import { fmtDate } from "../lib/format";
import "../styles/public.css";

const dayOf = (iso: string) => {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
};

interface Filters {
  q: string;
  status: string;
  tournament: string;
  team: string;
  date: string;
}
const NO_FILTERS: Filters = { q: "", status: "", tournament: "", team: "", date: "" };

export default function HomePage() {
  const state = useLoad(() => api.get<HomeResponse>("/public/home"), []);
  usePoll(() => state.reload(), 5000);
  const [f, setF] = useState<Filters>(NO_FILTERS);
  const set = (k: keyof Filters) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  const active = Object.values(f).some(Boolean);

  return (
    <div className="stack-lg">
      <PageHead title="Underarm cricket tournaments" subtitle="Follow live scores, upcoming matches, results and standings. No sign-in needed." />
      {state.error && state.data && (
        <Alert kind="warning" title="Could not refresh">
          <p style={{ margin: 0 }}>We are showing the last information we received. We will keep trying.</p>
        </Alert>
      )}
      <Async state={state}>
        {(d) => <HomeBody data={d} f={f} set={set} active={active} clear={() => setF(NO_FILTERS)} />}
      </Async>
    </div>
  );
}

function HomeBody({ data, f, set, active, clear }: { data: HomeResponse; f: Filters; set: (k: keyof Filters) => (v: string) => void; active: boolean; clear: () => void }) {
  const q = f.q.trim().toLowerCase();
  const team = f.team.trim().toLowerCase();

  const matchOk = (m: HomeItem) => {
    if (f.tournament && m.tournamentId !== f.tournament) return false;
    if (team && !`${m.teamA?.name ?? ""} ${m.teamA?.shortCode ?? ""} ${m.teamB?.name ?? ""} ${m.teamB?.shortCode ?? ""}`.toLowerCase().includes(team)) return false;
    if (f.date && dayOf(m.fixture.scheduledAt) !== f.date) return false;
    if (q && !`${m.tournamentName} ${m.teamA?.name ?? ""} ${m.teamB?.name ?? ""} ${m.fixture.venue}`.toLowerCase().includes(q)) return false;
    return true;
  };
  const live = data.live.filter(matchOk);
  const upcoming = data.upcoming.filter(matchOk);
  const results = data.results.filter(matchOk);

  const tournaments = useMemo(
    () =>
      data.tournaments.filter((t) => {
        if (f.tournament && t.id !== f.tournament) return false;
        if (f.status && t.status !== f.status) return false;
        if (q && !`${t.name} ${t.season} ${t.location}`.toLowerCase().includes(q)) return false;
        if (f.date && !(t.startDate.slice(0, 10) <= f.date && f.date <= t.endDate.slice(0, 10))) return false;
        // A team-name filter can only be applied to matches, so a tournament stays listed if any of its matches matches.
        if (team && ![...data.live, ...data.upcoming, ...data.results].some((m) => m.tournamentId === t.id && `${m.teamA?.name ?? ""} ${m.teamB?.name ?? ""}`.toLowerCase().includes(team))) return false;
        return true;
      }),
    [data, f.tournament, f.status, f.date, q, team],
  );

  return (
    <>
      <section className="card" aria-labelledby="find-h">
        <h2 id="find-h" className="card__title">Find a tournament or match</h2>
        <div className="pub-grid pub-filters">
          <TextField label="Search" value={f.q} onChange={set("q")} placeholder="Tournament, team or ground" type="search" />
          <SelectField label="Tournament" value={f.tournament} onChange={set("tournament")} placeholder="All tournaments" options={data.tournaments.map((t) => ({ value: t.id, label: `${t.name} (${t.season})` }))} />
          <SelectField
            label="Tournament status"
            value={f.status}
            onChange={set("status")}
            placeholder="Any status"
            options={[
              { value: "published", label: "Published (not started)" },
              { value: "in_progress", label: "In progress" },
              { value: "completed", label: "Completed" },
              { value: "archived", label: "Archived" },
            ]}
          />
          <TextField label="Team name" value={f.team} onChange={set("team")} placeholder="For example Tigers" />
          <TextField label="Date" type="date" value={f.date} onChange={set("date")} />
        </div>
        {active && (
          <button className="btn btn-secondary btn-sm" onClick={clear}>Clear filters</button>
        )}
      </section>

      <section aria-labelledby="live-h">
        <h2 id="live-h">Live now</h2>
        <div aria-live="polite">
          {live.length ? (
            <div className="pub-grid">{live.map((m) => <MatchCard key={m.matchId} item={m} showScore />)}</div>
          ) : (
            <Empty title={active ? "No live matches match your filters" : "No matches are live right now"}>
              {active ? "Try clearing the filters." : "When a match starts it will appear here with its score, updated every few seconds."}
            </Empty>
          )}
        </div>
      </section>

      <section aria-labelledby="up-h">
        <h2 id="up-h">Upcoming matches</h2>
        {upcoming.length ? (
          <div className="pub-grid">{upcoming.map((m) => <MatchCard key={m.matchId} item={m} />)}</div>
        ) : (
          <Empty title="No upcoming matches">{active ? "Nothing scheduled matches your filters." : "No fixtures yet - the organizer will add them soon."}</Empty>
        )}
      </section>

      <section aria-labelledby="res-h">
        <h2 id="res-h">Latest results</h2>
        {results.length ? (
          <div className="pub-grid">{results.map((m) => <MatchCard key={m.matchId} item={m} />)}</div>
        ) : (
          <Empty title="No results yet">{active ? "No finished matches match your filters." : "Results will appear here as soon as matches finish."}</Empty>
        )}
      </section>

      <section aria-labelledby="tour-h">
        <h2 id="tour-h">Tournaments</h2>
        <p className="muted text-small" role="status">{tournaments.length} tournament{tournaments.length === 1 ? "" : "s"} shown.</p>
        {tournaments.length ? (
          <div className="pub-grid">
            {tournaments.map((t) => (
              <Link key={t.id} to={`/t/${t.slug}`} className="card card-link pub-card">
                <h3 className="card__title" style={{ margin: 0 }}>{t.name}</h3>
                <div className="cluster">
                  <TournamentStatusTag status={t.status} />
                  <span className="text-small muted">{t.season}</span>
                </div>
                <p className="text-small muted" style={{ margin: 0 }}>{t.location}</p>
                <p className="text-small" style={{ margin: 0 }}>{fmtDate(t.startDate)} to {fmtDate(t.endDate)}</p>
              </Link>
            ))}
          </div>
        ) : (
          <Empty title={data.tournaments.length ? "No tournaments match your filters" : "No tournaments yet"}>
            {data.tournaments.length ? "Try a different search or clear the filters." : "Tournaments appear here once an organizer publishes them. Please check back soon."}
          </Empty>
        )}
      </section>
    </>
  );
}
