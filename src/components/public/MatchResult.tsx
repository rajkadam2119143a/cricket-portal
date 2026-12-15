import type { OfficialResult } from "../../lib/engine/committee";
import type { ProposedResult } from "../../lib/engine/types";
import { playerName, type PlayerLite } from "../../lib/format";
import { Alert, Card, How, Icon } from "../ui";
import type { MatchRuling, ScorecardResponse } from "./types";

const CASE_TEXT: Record<string, string> = {
  protest: "Protest",
  score_correction: "Score correction",
  abandonment: "Abandoned match",
  forfeit: "Forfeit",
  tie_procedure: "Tied match",
  penalty: "Penalty",
  eligibility: "Player eligibility",
  other: "Other decision",
};

/** The official result; calculated result and committee ruling side by side when the committee decided. */
export function ResultCard({ official, calculated, rulings, status, pendingCase }: { official: OfficialResult | null; calculated: ProposedResult | null; rulings: MatchRuling[]; status: string; pendingCase?: boolean }) {
  if (!official) {
    return (
      <Card title="Result">
        <p style={{ margin: 0 }}>
          {status === "result_pending" || pendingCase
            ? "The match is over, but the result is waiting for the rules committee to decide. It will appear here once confirmed."
            : calculated
              ? `If nothing changes: ${calculated.summary}`
              : "There is no result yet."}
        </p>
        {(status === "result_pending" || pendingCase) && calculated && <p className="muted text-small" style={{ margin: "var(--space-sm) 0 0" }}>Result calculated from the scorecard (not official yet): {calculated.summary}</p>}
      </Card>
    );
  }
  if (official.source !== "committee") {
    return (
      <Card title="Result">
        <p style={{ margin: 0 }}><b>{official.summary}</b></p>
        <p className="text-small muted" style={{ margin: "var(--space-xs) 0 0" }}>Worked out automatically from the scorecard under the tournament rules.</p>
      </Card>
    );
  }
  return (
    <section className="stack" aria-labelledby="res-h">
      <h2 id="res-h">Result</h2>
      <Alert kind="info" title="The rules committee made the final decision">
        <p style={{ margin: 0 }}>
          The scorecard produced one result, but the rules committee reviewed this match and made a ruling. The committee's decision is the official result and is the one used in the points table.
        </p>
      </Alert>
      <div className="pub-versus">
        <Card title="Calculated from the scorecard" flat>
          <p style={{ margin: 0 }}>{calculated?.summary ?? "No result could be calculated from the scorecard."}</p>
          <p className="text-small muted" style={{ margin: "var(--space-xs) 0 0" }}>This is what the scores alone say. It is not the official result.</p>
        </Card>
        <Card title="Committee ruling (official)" tint flat>
          <p style={{ margin: 0 }}><b>{official.summary}</b></p>
          {rulings.map((r, i) => (
            <div key={i} style={{ marginTop: "var(--space-sm)" }}>
              <p className="text-small" style={{ margin: 0 }}><b>{CASE_TEXT[r.caseType] ?? r.caseType}:</b> {r.outcomeLabel}</p>
              {r.reason && <p className="text-small" style={{ margin: 0 }}>Reason: {r.reason}</p>}
              {r.ruleRef && <p className="text-caption" style={{ margin: 0 }}>Rule: {r.ruleRef}</p>}
            </div>
          ))}
        </Card>
      </div>
    </section>
  );
}

export function PotmCard({ potm, players, teams }: { potm: NonNullable<ScorecardResponse["potm"]>; players: Record<string, PlayerLite>; teams: Record<string, { name: string }> }) {
  const winners = potm.winners;
  return (
    <Card title="Player of the match">
      <div className="stack">
        {winners.length ? (
          <p style={{ margin: 0 }}>
            <Icon name="trophy" /> <b>{winners.map((w) => playerName(players, w)).join(" and ")}</b>
            {winners.length > 1 ? " (shared)" : ""}
          </p>
        ) : (
          <p className="muted" style={{ margin: 0 }}>No player has earned the award yet.</p>
        )}
        {potm.provisional && (
          <div className="provisional">
            <p style={{ margin: 0 }}><b>Provisional.</b> {potm.provisionalReason ?? "This award may still change."}</p>
          </div>
        )}
        {potm.table.length > 0 && (
          <div className="table-wrap">
            <table className="stackable">
              <caption className="sr-only">Player of the match points</caption>
              <thead>
                <tr>
                  <th scope="col">Player</th>
                  <th scope="col">Team</th>
                  <th scope="col" className="num">Runs</th>
                  <th scope="col" className="num">Wickets</th>
                  <th scope="col" className="num">Catches</th>
                  <th scope="col" className="num">Stumpings</th>
                  <th scope="col" className="num">Run outs</th>
                  <th scope="col" className="num">Points</th>
                </tr>
              </thead>
              <tbody>
                {potm.table.map((r) => (
                  <tr key={r.playerId} className={winners.includes(r.playerId) ? "rank-top" : undefined}>
                    <td data-label="Player" className="cell-title">{playerName(players, r.playerId)}</td>
                    <td data-label="Team">{teams[r.teamId]?.name ?? "-"}</td>
                    <td data-label="Runs" className="num">{r.runs}</td>
                    <td data-label="Wickets" className="num">{r.wickets}</td>
                    <td data-label="Catches" className="num">{r.catches}</td>
                    <td data-label="Stumpings" className="num">{r.stumpings}</td>
                    <td data-label="Run outs" className="num">{r.runOuts}</td>
                    <td data-label="Points" className="num"><b>{r.points}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <How summary="How is this worked out?">{potm.explanation}</How>
      </div>
    </Card>
  );
}
