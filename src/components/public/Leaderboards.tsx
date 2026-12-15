import { useState } from "react";
import { Link } from "react-router-dom";
import { oversDisplay } from "../../lib/engine/calc";
import type { LeaderRow, Leaderboard, TournamentStats } from "../../lib/engine/awards";
import { fmtNum, playerName, type PlayerLite } from "../../lib/format";
import { Card, Empty, How } from "../ui";
import type { PublicTeam } from "./types";

type Col = { label: string; get: (v: LeaderRow["values"]) => string };
const num = (k: string): Col["get"] => (v) => (v[k] === null || v[k] === undefined ? "-" : String(v[k]));
const dec = (k: string): Col["get"] => (v) => (typeof v[k] === "number" ? fmtNum(v[k] as number) : "-");
const overs: Col["get"] = (v) => (typeof v.legalBalls === "number" ? oversDisplay(v.legalBalls) : "-");

const BAT: Record<string, Col[]> = {
  best_batter: [{ label: "Runs", get: num("runs") }, { label: "Balls", get: num("balls") }, { label: "Innings", get: num("innings") }, { label: "Highest", get: num("highest") }, { label: "Strike rate", get: dec("strikeRate") }],
  most_runs: [{ label: "Runs", get: num("runs") }, { label: "Innings", get: num("innings") }, { label: "Not outs", get: num("notOuts") }, { label: "Fours", get: num("fours") }, { label: "Sixes", get: num("sixes") }],
  highest_score: [{ label: "Highest", get: num("highest") }, { label: "Runs in total", get: num("runs") }, { label: "Innings", get: num("innings") }],
  best_strike_rate: [{ label: "Strike rate", get: dec("strikeRate") }, { label: "Runs", get: num("runs") }, { label: "Balls", get: num("balls") }],
  most_fours: [{ label: "Fours", get: num("fours") }, { label: "Runs", get: num("runs") }, { label: "Innings", get: num("innings") }],
  most_sixes: [{ label: "Sixes", get: num("sixes") }, { label: "Runs", get: num("runs") }, { label: "Innings", get: num("innings") }],
  most_wickets: [{ label: "Wickets", get: num("wickets") }, { label: "Best", get: num("best") }, { label: "Overs", get: overs }, { label: "Runs", get: num("runs") }, { label: "Economy", get: dec("economy") }],
  best_bowler: [{ label: "Wickets", get: num("wickets") }, { label: "Economy", get: dec("economy") }, { label: "Runs", get: num("runs") }, { label: "Overs", get: overs }, { label: "Best", get: num("best") }],
  best_economy: [{ label: "Economy", get: dec("economy") }, { label: "Overs", get: overs }, { label: "Runs", get: num("runs") }, { label: "Wickets", get: num("wickets") }],
};
const FALLBACK: Col[] = [{ label: "Matches", get: num("matches") }];

const ORDER = ["best_batter", "most_runs", "highest_score", "best_strike_rate", "most_fours", "most_sixes", "most_wickets", "best_bowler", "best_economy"];
const LIMIT = 10;

function Board({ board, teams, players }: { board: Leaderboard; teams: Record<string, PublicTeam>; players: Record<string, PlayerLite> }) {
  const [all, setAll] = useState(false);
  const cols = BAT[board.key] ?? FALLBACK;
  const rows = all ? board.rows : board.rows.slice(0, LIMIT);
  return (
    <Card title={board.title}>
      <div className="stack">
        <p className="text-small" style={{ margin: 0 }}><b>Who qualifies:</b> {board.qualification}</p>
        {rows.length ? (
          <div className="table-wrap">
            <table className="stackable">
              <caption className="sr-only">{board.title}</caption>
              <thead>
                <tr>
                  <th scope="col">Rank</th>
                  <th scope="col">Player</th>
                  <th scope="col">Team</th>
                  {cols.map((c) => <th key={c.label} scope="col" className="num">{c.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.playerId} className={r.rank === 1 ? "rank-top" : undefined}>
                    <td data-label="Rank">{r.rank}{r.shared ? " (shared)" : ""}</td>
                    <td data-label="Player" className="cell-title">{playerName(players, r.playerId)}</td>
                    <td data-label="Team">{teams[r.teamId]?.name ?? "-"}</td>
                    {cols.map((c) => <td key={c.label} data-label={c.label} className="num">{c.get(r.values)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted" style={{ margin: 0 }}>Nobody qualifies yet. This fills in as matches are completed.</p>
        )}
        {board.rows.length > LIMIT && (
          <button className="btn btn-secondary btn-sm" onClick={() => setAll(!all)} aria-expanded={all}>
            {all ? "Show top 10 only" : `Show all ${board.rows.length} players`}
          </button>
        )}
        <How summary="How is this ranked?">
          <p>{board.rule}</p>
          <p style={{ margin: 0 }}>Players on the same rank are level on every measure used, so the rank is shared.</p>
        </How>
      </div>
    </Card>
  );
}

export function Leaderboards({ stats, teams, players, matchLink }: { stats: TournamentStats | undefined; teams: Record<string, PublicTeam>; players: Record<string, PlayerLite>; matchLink: (matchId: string) => { to: string; label: string } | null }) {
  if (!stats || (!stats.boards.some((b) => b.rows.length) && !stats.potmTally.length)) {
    return <Empty title="No player statistics yet">Leaderboards appear after the first match is completed.</Empty>;
  }
  const pos = (k: string) => (ORDER.indexOf(k) < 0 ? ORDER.length : ORDER.indexOf(k));
  const boards = [...stats.boards].sort((a, b) => pos(a.key) - pos(b.key));
  const potm = stats.potm.filter((p) => p.winners.length > 0);
  return (
    <div className="stack-lg">
      {boards.map((b) => <Board key={b.key} board={b} teams={teams} players={players} />)}
      <Card title="Player of the match awards">
        <div className="stack">
          {stats.potmTally.length ? (
            <div className="table-wrap">
              <table className="stackable">
                <caption className="sr-only">Player of the match awards</caption>
                <thead>
                  <tr>
                    <th scope="col">Rank</th>
                    <th scope="col">Player</th>
                    <th scope="col">Team</th>
                    <th scope="col" className="num">Awards</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.potmTally.map((r) => (
                    <tr key={r.playerId}>
                      <td data-label="Rank">{r.rank}{r.shared ? " (shared)" : ""}</td>
                      <td data-label="Player" className="cell-title">{playerName(players, r.playerId)}</td>
                      <td data-label="Team">{teams[r.teamId]?.name ?? "-"}</td>
                      <td data-label="Awards" className="num">{String(r.values.awards)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted" style={{ margin: 0 }}>No player-of-the-match awards have been confirmed yet.</p>
          )}
          <p className="text-small muted" style={{ margin: 0 }}>Awards that are still provisional (waiting for fielding details to be confirmed) are not counted yet.</p>
          {potm.length > 0 && (
            <How summary="Match by match">
              <ul className="list-plain">
                {potm.map((p) => {
                  const link = matchLink(p.matchId);
                  return (
                    <li key={p.matchId}>
                      {link ? <Link to={link.to}>{link.label}</Link> : "Match"}: {p.winners.map((w) => playerName(players, w)).join(", ")}
                      {p.provisional ? " (provisional)" : ""}
                    </li>
                  );
                })}
              </ul>
            </How>
          )}
        </div>
      </Card>
    </div>
  );
}
