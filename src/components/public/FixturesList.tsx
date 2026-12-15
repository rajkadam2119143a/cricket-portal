import { useState } from "react";
import { Link } from "react-router-dom";
import type { Fixture } from "../../lib/domain";
import { fmtDateTime, fmtTime } from "../../lib/format";
import { Empty, Icon, SelectField, StatusTag } from "../ui";
import { stageLabel } from "./MatchCards";
import type { PublicTeam } from "./types";

export const matchIdOf = (tid: string, f: Fixture) => `${tid}_${f.id}`;

export function FixtureRow({ f, teams, tid, tz }: { f: Fixture; teams: Record<string, PublicTeam>; tid: string; tz: string }) {
  const a = teams[f.teamAId]?.name ?? "Team to be decided";
  const b = teams[f.teamBId]?.name ?? "Team to be decided";
  const winner = f.winnerTeamId ? teams[f.winnerTeamId]?.name : null;
  return (
    <Link to={`/m/${matchIdOf(tid, f)}`} className="card card-link pub-card">
      <p className="text-caption muted" style={{ margin: 0 }}>{stageLabel(f)}{f.venue ? ` - ${f.venue}` : ""}</p>
      <h4 className="card__title" style={{ margin: 0 }}>{a} vs {b}</h4>
      <div className="cluster">
        <StatusTag status={f.status} />
        <span className="text-small muted">{fmtTime(f.scheduledAt, tz)}</span>
      </div>
      {f.resultSummary ? (
        <p className="text-small" style={{ margin: 0 }}><b>{f.resultSummary}</b></p>
      ) : winner ? (
        <p className="text-small" style={{ margin: 0 }}><b>{winner} won</b></p>
      ) : null}
      <span className="pub-card__more">{f.status === "scheduled" ? "Match details" : "Scorecard"} <Icon name="chevron" /></span>
    </Link>
  );
}

const dayKey = (iso: string, tz: string) => {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
};

const FINISHED = ["completed", "abandoned", "cancelled"];

export function FixturesList({ fixtures, teams, tid, tz, filters = true }: { fixtures: Fixture[]; teams: Record<string, PublicTeam>; tid: string; tz: string; filters?: boolean }) {
  const [team, setTeam] = useState("");
  const [show, setShow] = useState("");
  if (!fixtures.length) return <Empty title="No fixtures yet">The organizer will add the match schedule soon. Check back later.</Empty>;

  const shown = fixtures
    .filter((f) => !team || f.teamAId === team || f.teamBId === team)
    .filter((f) => !show || (show === "live" ? ["live", "innings_break"].includes(f.status) : show === "finished" ? FINISHED.includes(f.status) : !FINISHED.includes(f.status) && !["live", "innings_break"].includes(f.status)))
    .sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt));
  const groups: { key: string; at: string; items: Fixture[] }[] = [];
  for (const f of shown) {
    const k = dayKey(f.scheduledAt, tz);
    const g = groups.find((x) => x.key === k);
    if (g) g.items.push(f);
    else groups.push({ key: k, at: f.scheduledAt, items: [f] });
  }

  return (
    <div className="stack-lg">
      {filters && (
        <div className="pub-grid pub-filters">
          <SelectField label="Team" value={team} onChange={setTeam} placeholder="All teams" options={Object.values(teams).map((t) => ({ value: t.id, label: t.name }))} />
          <SelectField
            label="Show"
            value={show}
            onChange={setShow}
            placeholder="All matches"
            options={[
              { value: "upcoming", label: "Still to play" },
              { value: "live", label: "Live now" },
              { value: "finished", label: "Finished" },
            ]}
          />
        </div>
      )}
      {groups.length === 0 && <Empty title="No matches match your choice">Try a different team or clear the filters above.</Empty>}
      {groups.map((g) => (
        <section key={g.key} aria-label={fmtDateTime(g.at, tz, { dateStyle: "full", timeStyle: undefined })}>
          <h3>{fmtDateTime(g.at, tz, { dateStyle: "full", timeStyle: undefined })}</h3>
          <div className="pub-grid">{g.items.map((f) => <FixtureRow key={f.id} f={f} teams={teams} tid={tid} tz={tz} />)}</div>
        </section>
      ))}
    </div>
  );
}
