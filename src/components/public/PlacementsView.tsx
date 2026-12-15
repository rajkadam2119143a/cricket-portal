import type { Placements } from "../../lib/engine/placements";
import { Alert, Card, Empty, How, Icon } from "../ui";
import type { PublicTeam } from "./types";

export function PlacementsView({ placements, teams }: { placements: Placements | undefined; teams: Record<string, PublicTeam> }) {
  const nm = (ids: string[]) => ids.map((id) => teams[id]?.name ?? "Team").join(" and ");
  if (!placements) {
    return (
      <Card title="Champion">
        <Empty title="Not decided yet">The champion will be shown here once the tournament has results.</Empty>
      </Card>
    );
  }
  const champ = placements.champions;
  return (
    <section className="stack" aria-labelledby="champ-h">
      <h2 id="champ-h">Champion and final positions</h2>
      {placements.provisional && (
        <Alert kind="warning" title="Provisional">
          <p style={{ margin: 0 }}>These positions are not final and may still change.</p>
          {placements.notes.length > 0 && <ul>{placements.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
        </Alert>
      )}
      {champ.length > 0 ? (
        <div className="banner">
          <p className="text-small" style={{ margin: 0 }}><Icon name="trophy" /> {placements.provisional ? "Leading (provisional)" : champ.length > 1 ? "Joint champions" : "Champion"}</p>
          <h3 style={{ margin: 0 }}>{nm(champ)}</h3>
        </div>
      ) : (
        <Empty title="No champion yet">The champion is worked out from the final (or the league table) once all matches are finished.</Empty>
      )}
      {placements.placements.length > 0 && (
        <Card title="Final positions">
          <ol className="list-plain">
            {placements.placements.map((p) => (
              <li key={`${p.position}-${p.teamIds.join("-")}`}>
                <b>{p.position}. {p.label}</b>: {nm(p.teamIds)}
                <How summary="Why?">{p.basis}</How>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </section>
  );
}
