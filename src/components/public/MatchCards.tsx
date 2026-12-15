import { Link } from "react-router-dom";
import type { Fixture } from "../../lib/domain";
import type { LiveView } from "../../lib/engine/view";
import { STAGE_TEXT, TOURNAMENT_STATUS_TEXT, fmtDateTime } from "../../lib/format";
import { Icon, StatusTag } from "../ui";
import type { HomeItem, TeamMini } from "./types";

/** Tournament status as text + icon (never colour alone). */
export function TournamentStatusTag({ status }: { status: string }) {
  const icon = status === "in_progress" ? "live" : status === "completed" ? "trophy" : status === "archived" ? "lock" : "clock";
  return (
    <span className="tag">
      <Icon name={icon} /> {TOURNAMENT_STATUS_TEXT[status] ?? status}
    </span>
  );
}

export const stageLabel = (f: Pick<Fixture, "stage" | "round" | "group">) => [f.round || STAGE_TEXT[f.stage] || f.stage, f.group ? `Group ${f.group}` : ""].filter(Boolean).join(" - ");

/** "Team A vs Team B" for a fixture. */
export const versus = (a: TeamMini | null | undefined, b: TeamMini | null | undefined) => `${a?.name ?? "Team to be decided"} vs ${b?.name ?? "Team to be decided"}`;

/** Short, plain-language score line for a live match, built from the shared LiveView. */
export function MiniScore({ view, teams }: { view: LiveView | null | undefined; teams: Record<string, { name: string }> }) {
  const nm = (id: string | null) => (id ? (teams[id]?.name ?? "Team") : "-");
  if (!view || !view.score) return <p className="muted text-small" style={{ margin: 0 }}>{view?.inningsStatusText || "Play has not started yet."}</p>;
  const s = view.score;
  const first = view.firstInningsSummary;
  return (
    <div className="pub-mini">
      {first && view.target !== null && (
        <p className="text-small muted" style={{ margin: 0 }}>
          {nm(first.teamId)} {first.runs}/{first.wickets} ({first.overs} ov)
        </p>
      )}
      <p className="pub-mini__score">
        <span>{nm(view.battingTeamId)}</span> <b className="mono">{s.runs}/{s.wickets}</b> <span className="text-small muted">({s.overs} / {s.oversLimit} ov)</span>
      </p>
      {view.inningsStatusText && <p className="text-small" style={{ margin: 0 }}>{view.inningsStatusText}</p>}
    </div>
  );
}

/** A match as a tappable card. `showScore` shows the mini live score. */
export function MatchCard({ item, showScore }: { item: HomeItem; showScore?: boolean }) {
  const f = item.fixture;
  const teams: Record<string, TeamMini> = {};
  if (item.teamA) teams[item.teamA.id] = item.teamA;
  if (item.teamB) teams[item.teamB.id] = item.teamB;
  return (
    <Link to={`/m/${item.matchId}`} className="card card-link pub-card">
      <p className="text-caption muted" style={{ margin: 0 }}>{item.tournamentName} - {stageLabel(f)}</p>
      <h3 className="card__title" style={{ margin: 0 }}>{versus(item.teamA, item.teamB)}</h3>
      <div className="cluster">
        <StatusTag status={f.status} />
        <span className="text-small muted">{fmtDateTime(f.scheduledAt)}</span>
      </div>
      {f.venue && <p className="text-small muted" style={{ margin: 0 }}>{f.venue}</p>}
      {showScore ? <MiniScore view={item.view} teams={teams} /> : f.resultSummary ? <p className="text-small" style={{ margin: 0 }}><b>{f.resultSummary}</b></p> : null}
      <span className="pub-card__more">{showScore ? "Follow live" : f.status === "scheduled" ? "Match details" : "Full scorecard"} <Icon name="chevron" /></span>
    </Link>
  );
}
