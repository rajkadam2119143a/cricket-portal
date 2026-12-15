import { economy, oversDisplay, runRate, strikeRate } from "../../lib/engine/calc";
import type { BatterStat, InningsState } from "../../lib/engine/types";
import { fmtNum, playerName, type PlayerLite } from "../../lib/format";
import { Card, Empty } from "../ui";

type PIdx = Record<string, PlayerLite>;

/** "b Bowler", "c Fielder b Bowler", "run out (Fielder)", "not out", "retired hurt"... */
export function dismissalText(b: BatterStat, inn: InningsState, players: PIdx): string {
  if (b.status === "retired_hurt") return "retired hurt";
  if (b.status === "batting") return inn.status === "in_progress" ? "batting" : "not out";
  const d = b.dismissal;
  if (!d) return "out";
  const bowler = d.bowlerId ? playerName(players, d.bowlerId) : "";
  const fielder = d.fielderId ? playerName(players, d.fielderId) : "";
  switch (d.type) {
    case "bowled": return bowler ? `b ${bowler}` : "bowled";
    case "caught": return d.fielderId && d.fielderId === d.bowlerId ? `c & b ${bowler}` : `c ${fielder || "fielder"}${bowler ? ` b ${bowler}` : ""}`;
    case "stumped": return `st ${fielder || "keeper"}${bowler ? ` b ${bowler}` : ""}`;
    case "run_out": return fielder ? `run out (${fielder})` : "run out";
    case "hit_wicket": return bowler ? `hit wicket b ${bowler}` : "hit wicket";
    case "retired_out": return "retired out";
    case "obstructing_field": return "obstructing the field";
    default: return "out";
  }
}

const INNINGS_NAME = (inn: InningsState, name: string, nth: number) => (inn.kind === "super_over" ? `${name} - super over` : `${name} - ${nth === 1 ? "1st" : "2nd"} innings`);

const END_TEXT: Record<string, string> = { all_out: "All out", overs_complete: "Overs completed", target_reached: "Target reached", manual: "Innings closed" };

function InningsCard({ inn, nth, teams, players, xi }: { inn: InningsState; nth: number; teams: Record<string, { name: string }>; players: PIdx; xi: Record<string, string[]> }) {
  const team = teams[inn.battingTeamId]?.name ?? "Team";
  const ex = inn.extras;
  const extrasTotal = ex.wides + ex.noBalls + ex.byes + ex.legByes + ex.penalty;
  const rr = runRate(inn.runs, inn.legalBalls);
  const order = inn.battingOrder.filter((id) => inn.batters[id]);
  const dnb = (xi[inn.battingTeamId] ?? []).filter((id) => !inn.batters[id]);
  const bowlers = Object.values(inn.bowlers);
  return (
    <Card title={INNINGS_NAME(inn, team, nth)}>
      <div className="stack">
        <p style={{ margin: 0 }}>
          <b className="pub-total mono">{inn.runs}/{inn.wickets}</b> <span className="muted">({oversDisplay(inn.legalBalls)} of {inn.oversLimit} overs)</span>
        </p>
        <p className="text-small" style={{ margin: 0 }}>
          Run rate {fmtNum(rr)}
          {inn.target !== null && ` - target ${inn.target}`}
          {inn.status === "completed" && inn.endReason ? ` - ${END_TEXT[inn.endReason] ?? inn.endReason}` : inn.status === "in_progress" ? " - in progress" : ""}
          {inn.endNote ? ` (${inn.endNote})` : ""}
        </p>

        <div className="table-wrap">
          <table className="stackable">
            <caption className="sr-only">{team} batting</caption>
            <thead>
              <tr>
                <th scope="col">Batter</th>
                <th scope="col">How out</th>
                <th scope="col" className="num">Runs</th>
                <th scope="col" className="num">Balls</th>
                <th scope="col" className="num">4s</th>
                <th scope="col" className="num">6s</th>
                <th scope="col" className="num">Strike rate</th>
              </tr>
            </thead>
            <tbody>
              {order.map((id) => {
                const b = inn.batters[id];
                return (
                  <tr key={id}>
                    <td data-label="Batter" className="cell-title">{playerName(players, id)}</td>
                    <td data-label="How out">{dismissalText(b, inn, players)}</td>
                    <td data-label="Runs" className="num"><b>{b.runs}</b></td>
                    <td data-label="Balls" className="num">{b.balls}</td>
                    <td data-label="4s" className="num">{b.fours}</td>
                    <td data-label="6s" className="num">{b.sixes}</td>
                    <td data-label="Strike rate" className="num">{fmtNum(strikeRate(b.runs, b.balls))}</td>
                  </tr>
                );
              })}
              {order.length === 0 && (
                <tr><td colSpan={7} className="cell-title">No batters yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <p className="text-small" style={{ margin: 0 }}>
          <b>Extras {extrasTotal}</b> (wides {ex.wides}, no-balls {ex.noBalls}, byes {ex.byes}, leg byes {ex.legByes}, penalty {ex.penalty})
        </p>
        <p className="text-small" style={{ margin: 0 }}>
          <b>Total {inn.runs}/{inn.wickets}</b> in {oversDisplay(inn.legalBalls)} overs
        </p>
        {dnb.length > 0 && <p className="text-small muted" style={{ margin: 0 }}>Did not bat: {dnb.map((id) => playerName(players, id)).join(", ")}</p>}

        {inn.fallOfWickets.length > 0 && (
          <div>
            <h4 className="text-small" style={{ margin: "0 0 var(--space-xs)" }}>Fall of wickets</h4>
            <ol className="list-plain text-small">
              {inn.fallOfWickets.map((w) => (
                <li key={w.wicket}>
                  <b>{w.wicket}-{w.runs}</b> ({playerName(players, w.batterId)}, {oversDisplay(w.legalBalls)} ov)
                </li>
              ))}
            </ol>
          </div>
        )}

        <div className="table-wrap">
          <table className="stackable">
            <caption className="sr-only">{teams[inn.bowlingTeamId]?.name ?? "Team"} bowling</caption>
            <thead>
              <tr>
                <th scope="col">Bowler</th>
                <th scope="col" className="num">Overs</th>
                <th scope="col" className="num">Maidens</th>
                <th scope="col" className="num">Runs</th>
                <th scope="col" className="num">Wickets</th>
                <th scope="col" className="num">Economy</th>
                <th scope="col" className="num">Wides</th>
                <th scope="col" className="num">No-balls</th>
              </tr>
            </thead>
            <tbody>
              {bowlers.map((b) => (
                <tr key={b.playerId}>
                  <td data-label="Bowler" className="cell-title">{playerName(players, b.playerId)}</td>
                  <td data-label="Overs" className="num">{oversDisplay(b.legalBalls)}</td>
                  <td data-label="Maidens" className="num">{b.maidens}</td>
                  <td data-label="Runs" className="num">{b.runs}</td>
                  <td data-label="Wickets" className="num"><b>{b.wickets}</b></td>
                  <td data-label="Economy" className="num">{fmtNum(economy(b.runs, b.legalBalls))}</td>
                  <td data-label="Wides" className="num">{b.wides}</td>
                  <td data-label="No-balls" className="num">{b.noBalls}</td>
                </tr>
              ))}
              {bowlers.length === 0 && (
                <tr><td colSpan={8} className="cell-title">No bowling yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </Card>
  );
}

export function ScorecardView({ innings, teams, players, xi }: { innings: InningsState[]; teams: Record<string, { name: string }>; players: PIdx; xi: Record<string, string[]> }) {
  if (!innings.length) return <Empty title="No scorecard yet">The scorecard appears once the first ball has been bowled.</Empty>;
  let regular = 0;
  return (
    <div className="stack-lg">
      {innings.map((inn) => {
        if (inn.kind === "regular") regular += 1;
        return <InningsCard key={inn.index} inn={inn} nth={regular} teams={teams} players={players} xi={xi} />;
      })}
    </div>
  );
}
