import type { Standings } from "../../lib/engine/standings";
import { fmtNrr } from "../../lib/format";
import { Alert, Card, Empty, How, TeamName } from "../ui";
import type { PublicTeam } from "./types";

const TIE_LABEL: Record<string, string> = {
  points: "Points",
  nrr: "Net run rate",
  wins: "Most wins",
  head_to_head: "Head-to-head wins",
  runs_scored: "Most runs scored",
  fewest_losses: "Fewest losses",
  fewest_runs_conceded: "Fewest runs conceded",
};

const FORM_TEXT: Record<string, string> = { W: "Win", L: "Loss", T: "Tie", N: "No result" };

export function ProvisionalBanner({ reasons, what = "This table" }: { reasons: string[]; what?: string }) {
  return (
    <Alert kind="warning" title="Provisional">
      <p style={{ margin: 0 }}>{what} is not final yet and may change.</p>
      {reasons.length > 0 && <ul>{reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
    </Alert>
  );
}

/** One points table with the tie-break order and plain-language explanations. */
export function StandingsTable({ standings, teams, title }: { standings: Standings; teams: Record<string, PublicTeam>; title?: string }) {
  const nm = (id: string) => <TeamName team={teams[id]} />;
  const dec = standings.decimals ?? 3;
  const body = (
    <div className="stack">
      {standings.provisional && <ProvisionalBanner reasons={standings.provisionalReasons} />}
      <div className="table-wrap">
        <table className="stackable">
          <caption className="sr-only">{title ?? "Points table"}</caption>
          <thead>
            <tr>
              <th scope="col">Rank</th>
              <th scope="col">Team</th>
              <th scope="col" className="num">Played</th>
              <th scope="col" className="num">Won</th>
              <th scope="col" className="num">Lost</th>
              <th scope="col" className="num">Tied</th>
              <th scope="col" className="num">No result</th>
              <th scope="col" className="num">Points</th>
              <th scope="col" className="num">NRR</th>
              <th scope="col" className="num">Runs for</th>
              <th scope="col" className="num">Runs against</th>
              <th scope="col">Form</th>
            </tr>
          </thead>
          <tbody>
            {standings.rows.map((r) => (
              <tr key={r.teamId} className={r.rank === 1 ? "rank-top" : undefined}>
                <td data-label="Rank">{r.rank}{r.shared ? " (shared)" : ""}</td>
                <td data-label="Team" className="cell-title">{nm(r.teamId)}</td>
                <td data-label="Played" className="num">{r.played}</td>
                <td data-label="Won" className="num">{r.won}</td>
                <td data-label="Lost" className="num">{r.lost}</td>
                <td data-label="Tied" className="num">{r.tied}</td>
                <td data-label="No result" className="num">{r.noResult}</td>
                <td data-label="Points" className="num"><b>{r.points}</b></td>
                <td data-label="NRR" className="num">{fmtNrr(r.nrr, dec)}</td>
                <td data-label="Runs for" className="num">{r.runsFor} off {r.ballsFaced} balls</td>
                <td data-label="Runs against" className="num">{r.runsAgainst} off {r.ballsBowled} balls</td>
                <td data-label="Form">
                  {r.form.length ? (
                    <span className="pub-form">
                      {r.form.slice(-5).map((x, i) => (
                        <span key={i} className="tag" title={FORM_TEXT[x]}>
                          {x}<span className="sr-only"> ({FORM_TEXT[x]})</span>
                        </span>
                      ))}
                    </span>
                  ) : (
                    "-"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-small muted" style={{ margin: 0 }}>
        Form shows the last five results, oldest first: W win, L loss, T tie, N no result.
      </p>
      <p className="text-small" style={{ margin: 0 }}>
        <b>How teams are ranked:</b> {standings.tieBreakOrder.map((k, i) => `${i + 1}. ${TIE_LABEL[k] ?? k.replaceAll("_", " ")}`).join("  ")}. Teams still level after every step share a rank.
      </p>
      <How summary="Why is each team where it is?">
        <ul className="list-plain">
          {standings.rows.map((r) => (
            <li key={r.teamId}>
              <b>{r.rank}. {teams[r.teamId]?.name ?? "Team"}</b>: {r.explanation}
              {(r.bonusPoints !== 0 || r.adjustment !== 0) && (
                <span className="muted">
                  {" "}Points include {r.bonusPoints !== 0 ? `${r.bonusPoints} bonus` : ""}{r.bonusPoints !== 0 && r.adjustment !== 0 ? " and " : ""}{r.adjustment !== 0 ? `${r.adjustment > 0 ? "+" : ""}${r.adjustment} committee adjustment` : ""}.
                </span>
              )}
            </li>
          ))}
        </ul>
      </How>
      <How>
        <p>{standings.nrrNote}</p>
        <ul className="list-plain">
          {standings.rows.map((r) => (
            <li key={r.teamId} className="mono">
              <b>{teams[r.teamId]?.name ?? "Team"}</b>:{" "}
              {r.ballsFaced > 0 || r.ballsBowled > 0
                ? `(${r.runsFor} x 6 / ${r.ballsFaced}) - (${r.runsAgainst} x 6 / ${r.ballsBowled}) = ${fmtNrr(r.nrr, dec)}`
                : "No completed matches counted yet, so NRR is 0."}
            </li>
          ))}
        </ul>
      </How>
    </div>
  );
  return title ? <Card title={title}>{body}</Card> : body;
}

export function StandingsView({ overall, groups, teams }: { overall: Standings | null | undefined; groups: { group: string; standings: Standings }[]; teams: Record<string, PublicTeam> }) {
  if (groups.length > 0) {
    return (
      <div className="stack-lg">
        {groups.map((g) => <StandingsTable key={g.group} standings={g.standings} teams={teams} title={`Group ${g.group}`} />)}
      </div>
    );
  }
  if (!overall || overall.rows.length === 0) return <Empty title="No points table yet">The table appears once teams have been added and matches have been played.</Empty>;
  return <StandingsTable standings={overall} teams={teams} />;
}
