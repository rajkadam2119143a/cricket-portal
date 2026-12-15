import type { LiveView } from "../../lib/engine/view";
import { fmtNum, type PlayerLite, type TeamLite, playerName } from "../../lib/format";
import { Balls } from "./Balls";
import { StatusTag } from "../ui";

/**
 * Large, read-only scoreboard shared by the public live page and the scorer's console.
 * The score is the most prominent thing on the screen; everything is plain text so it works without colour.
 */
export function Scoreboard({ view, teams, players, status, updatedAt, stale }: { view: LiveView | null; teams: Record<string, TeamLite>; players: Record<string, PlayerLite>; status: string; updatedAt?: string | null; stale?: boolean }) {
  const name = (id: string | null) => (id ? (teams[id]?.name ?? "Team") : "-");
  if (!view || !view.score) {
    return (
      <div className="scoreboard" aria-live="polite">
        <div className="scoreboard__teams"><StatusTag status={status} /></div>
        <p className="scoreboard__status">{view?.inningsStatusText ?? "The match has not started."}</p>
      </div>
    );
  }
  const s = view.score;
  return (
    <section className="scoreboard" aria-label="Live scoreboard">
      <div className="scoreboard__teams">
        <span>{name(view.battingTeamId)} batting{view.inningsKind === "super_over" ? " (super over)" : ""}</span>
        <StatusTag status={status} />
      </div>
      <div className="scoreboard__score">
        <span className="scoreboard__runs" aria-label={`${s.runs} for ${s.wickets}`}>{s.runs}/{s.wickets}</span>
        <span className="scoreboard__overs">({s.overs} / {s.oversLimit} ov)</span>
      </div>
      <div className="scoreboard__meta">
        <span>CRR <b>{fmtNum(view.currentRunRate)}</b></span>
        {view.target !== null && <span>Target <b>{view.target}</b></span>}
        {view.runsRequired !== null && view.target !== null && <span>Need <b>{view.runsRequired}</b> from <b>{view.ballsRemaining}</b> balls</span>}
        {view.requiredRunRate !== null && <span>RRR <b>{fmtNum(view.requiredRunRate)}</b></span>}
        {view.freeHit && <span><b>FREE HIT</b></span>}
      </div>
      <p className="scoreboard__status" aria-live="polite">{view.inningsStatusText}</p>
      {view.firstInningsSummary && view.target !== null && (
        <p className="scoreboard__meta" style={{ margin: 0 }}>
          1st innings: {name(view.firstInningsSummary.teamId)} {view.firstInningsSummary.runs}/{view.firstInningsSummary.wickets} ({view.firstInningsSummary.overs} ov)
        </p>
      )}
      <div className="player-lines" style={{ color: "var(--color-grey-900)" }}>
        {view.striker && (
          <div className="player-line player-line--strike">
            <span><b>{playerName(players, view.striker.playerId)}</b> <span className="muted">on strike</span></span>
            <span className="mono">{view.striker.runs} ({view.striker.balls}) · {view.striker.fours}x4 {view.striker.sixes}x6</span>
          </div>
        )}
        {view.nonStriker && (
          <div className="player-line">
            <span><b>{playerName(players, view.nonStriker.playerId)}</b></span>
            <span className="mono">{view.nonStriker.runs} ({view.nonStriker.balls})</span>
          </div>
        )}
        {view.bowler && (
          <div className="player-line" style={{ gridColumn: "1 / -1" }}>
            <span><b>{playerName(players, view.bowler.playerId)}</b> <span className="muted">bowling</span></span>
            <span className="mono">{view.bowler.overs}-{view.bowler.maidens}-{view.bowler.runs}-{view.bowler.wickets} · econ {fmtNum(view.bowler.economy)}</span>
          </div>
        )}
        {view.needsNewBowler && <div className="player-line" style={{ gridColumn: "1 / -1" }}><span>New over - waiting for the next bowler.</span></div>}
      </div>
      <div style={{ color: "var(--color-white)" }}>
        <p className="text-caption" style={{ margin: "0 0 var(--space-xs)" }}>This over</p>
        <Balls balls={view.currentOver} label="This over" />
        <p className="text-caption" style={{ margin: "var(--space-sm) 0 var(--space-xs)" }}>Last {view.recent.length} deliveries</p>
        <Balls balls={view.recent} label="Last deliveries" />
      </div>
      {updatedAt !== undefined && (
        <p className="updated" style={{ margin: "var(--space-sm) 0 0" }}>
          {stale ? "Connection lost - showing the last score received. " : ""}Last updated {updatedAt ? new Date(updatedAt).toLocaleTimeString() : "-"}
        </p>
      )}
    </section>
  );
}
