import { Empty, TeamName } from "../ui";
import type { PublicTeam } from "./types";

/** Team cards with the squad. Only names, jersey numbers and playing styles are ever shown. */
export function TeamsView({ teams }: { teams: PublicTeam[] }) {
  if (!teams.length) return <Empty title="No teams yet">Teams will be listed here once the organizer has added them.</Empty>;
  return (
    <div className="pub-grid">
      {teams.map((t) => (
        <section key={t.id} className="card" aria-label={t.name}>
          <h3 className="card__title">
            <TeamName team={t} /> <span className="text-small muted">({t.shortCode})</span>
          </h3>
          {t.status === "withdrawn" && <p><span className="tag">Withdrawn from the tournament</span></p>}
          {t.players.length ? (
            <ul className="list-plain">
              {t.players.map((p) => (
                <li key={p.id} className="pub-player">
                  <span className="pub-player__no mono" aria-label={p.jersey !== null ? `Jersey ${p.jersey}` : "No jersey number"}>{p.jersey !== null ? `#${p.jersey}` : "-"}</span>
                  <span>
                    {p.displayName}
                    {t.captainPlayerId === p.id && <span className="tag" style={{ marginLeft: "var(--space-xs)" }}>Captain</span>}
                    {(p.battingStyle || p.bowlingStyle) && (
                      <span className="text-caption muted" style={{ display: "block" }}>{[p.battingStyle, p.bowlingStyle].filter(Boolean).join(" - ")}</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted" style={{ margin: 0 }}>The squad has not been announced yet.</p>
          )}
        </section>
      ))}
    </div>
  );
}
