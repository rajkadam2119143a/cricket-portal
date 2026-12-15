import { economy, strikeRate } from "./calc";
import type { Ruleset } from "./rules";
import type { InningsState } from "./types";

/* ------------------------------------------------------------------ *
 * Leaderboards and awards, calculated only from saved scorecards.
 * There is deliberately no function that lets anyone pick a winner.
 * ------------------------------------------------------------------ */

export interface AwardsMatch {
  id: string;
  teamAId: string;
  teamBId: string;
  resultType: string;
  fieldingConfirmed: boolean;
  innings: InningsState[];
  rules: Ruleset;
}

export interface PlayerAgg {
  playerId: string;
  teamId: string;
  matches: number;
  battingInnings: number;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  notOuts: number;
  highest: number;
  highestNotOut: boolean;
  bowlBalls: number;
  bowlRuns: number;
  wickets: number;
  maidens: number;
  bestWickets: number;
  bestRuns: number;
  catches: number;
  stumpings: number;
  runOuts: number;
}

export interface LeaderRow {
  rank: number;
  shared: boolean;
  playerId: string;
  teamId: string;
  /** Raw numbers behind the rank, for the "how was this calculated" panel. */
  values: Record<string, number | string | null>;
}
export interface Leaderboard {
  key: string;
  title: string;
  rule: string;
  qualification: string;
  rows: LeaderRow[];
  winners: string[];
}

export interface PotmResult {
  matchId: string;
  winners: string[];
  provisional: boolean;
  provisionalReason: string | null;
  formula: Ruleset["potm"];
  table: { playerId: string; teamId: string; runs: number; wickets: number; catches: number; stumpings: number; runOuts: number; points: number }[];
  explanation: string;
}

export interface TournamentStats {
  players: PlayerAgg[];
  boards: Leaderboard[];
  potm: PotmResult[];
  potmTally: LeaderRow[];
}

const isCounted = (inn: InningsState, rules: Ruleset) => inn.kind === "regular" || rules.includeSuperOverInStats;

export function aggregatePlayers(matches: AwardsMatch[], rules: Ruleset): PlayerAgg[] {
  const map = new Map<string, PlayerAgg>();
  const get = (playerId: string, teamId: string) => {
    let p = map.get(playerId);
    if (!p) {
      p = { playerId, teamId, matches: 0, battingInnings: 0, runs: 0, balls: 0, fours: 0, sixes: 0, notOuts: 0, highest: 0, highestNotOut: false, bowlBalls: 0, bowlRuns: 0, wickets: 0, maidens: 0, bestWickets: 0, bestRuns: 0, catches: 0, stumpings: 0, runOuts: 0 };
      map.set(playerId, p);
    }
    return p;
  };
  for (const m of matches) {
    if (m.resultType === "forfeit") continue;
    const seen = new Set<string>();
    for (const inn of m.innings) {
      if (!isCounted(inn, m.rules)) continue;
      for (const b of Object.values(inn.batters)) {
        const p = get(b.playerId, inn.battingTeamId);
        seen.add(b.playerId);
        p.battingInnings += 1;
        p.runs += b.runs;
        p.balls += b.balls;
        p.fours += b.fours;
        p.sixes += b.sixes;
        const notOut = b.status !== "out";
        if (notOut) p.notOuts += 1;
        if (b.runs > p.highest || (b.runs === p.highest && notOut && !p.highestNotOut)) {
          p.highest = b.runs;
          p.highestNotOut = notOut;
        }
      }
      for (const b of Object.values(inn.bowlers)) {
        const p = get(b.playerId, inn.bowlingTeamId);
        seen.add(b.playerId);
        p.bowlBalls += b.legalBalls;
        p.bowlRuns += b.runs;
        p.wickets += b.wickets;
        p.maidens += b.maidens;
        if (b.wickets > p.bestWickets || (b.wickets === p.bestWickets && b.wickets > 0 && b.runs < p.bestRuns)) {
          p.bestWickets = b.wickets;
          p.bestRuns = b.runs;
        } else if (p.bestWickets === 0 && p.bestRuns === 0 && b.legalBalls > 0) p.bestRuns = b.runs;
      }
      for (const f of Object.values(inn.fielding)) {
        const p = get(f.playerId, inn.bowlingTeamId);
        seen.add(f.playerId);
        p.catches += f.catches;
        p.stumpings += f.stumpings;
        p.runOuts += f.runOuts;
      }
    }
    for (const id of seen) map.get(id)!.matches += 1;
  }
  return [...map.values()];
}

type Metric = { key: string; value: (p: PlayerAgg) => number | null }[];

/** Sorts rows by a list of [value, direction] criteria; equal on all criteria = shared rank. */
function rankBy(
  players: PlayerAgg[],
  criteria: { get: (p: PlayerAgg) => number; dir: 1 | -1 }[],
  values: (p: PlayerAgg) => Record<string, number | string | null>,
): LeaderRow[] {
  const sorted = [...players].sort((a, b) => {
    for (const c of criteria) {
      const d = (c.get(b) - c.get(a)) * c.dir;
      if (Math.abs(d) > 1e-9) return d;
    }
    return a.playerId.localeCompare(b.playerId);
  });
  const rows: LeaderRow[] = [];
  sorted.forEach((p, i) => {
    const prev = sorted[i - 1];
    const same = prev && criteria.every((c) => Math.abs(c.get(prev) - c.get(p)) <= 1e-9);
    const rank = same ? rows[i - 1].rank : i + 1;
    if (same) rows[i - 1].shared = true;
    rows.push({ rank, shared: !!same, playerId: p.playerId, teamId: p.teamId, values: values(p) });
  });
  return rows;
}

const winnersOf = (rows: LeaderRow[]) => rows.filter((r) => r.rank === 1).map((r) => r.playerId);

export function buildLeaderboards(players: PlayerAgg[], rules: Ruleset): Leaderboard[] {
  const batters = players.filter((p) => p.battingInnings > 0);
  const bowlers = players.filter((p) => p.bowlBalls > 0);
  const sr = (p: PlayerAgg) => strikeRate(p.runs, p.balls) ?? 0;
  const econ = (p: PlayerAgg) => economy(p.bowlRuns, p.bowlBalls) ?? Infinity;
  const fmt1 = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);
  const batVals = (p: PlayerAgg) => ({ matches: p.matches, innings: p.battingInnings, runs: p.runs, balls: p.balls, highest: `${p.highest}${p.highestNotOut ? "*" : ""}`, notOuts: p.notOuts, strikeRate: fmt1(strikeRate(p.runs, p.balls)), fours: p.fours, sixes: p.sixes });
  const bowlVals = (p: PlayerAgg) => ({ matches: p.matches, legalBalls: p.bowlBalls, runs: p.bowlRuns, wickets: p.wickets, maidens: p.maidens, economy: fmt1(economy(p.bowlRuns, p.bowlBalls)), best: `${p.bestWickets}/${p.bestRuns}` });

  const boards: Leaderboard[] = [];
  const add = (key: string, title: string, rule: string, qualification: string, rows: LeaderRow[]) =>
    boards.push({ key, title, rule, qualification, rows, winners: rows.length ? winnersOf(rows) : [] });

  const runsRows = rankBy(batters, [{ get: (p) => p.runs, dir: 1 }], batVals);
  add("best_batter", "Best batter (most runs)", "Total batter runs across completed matches. Strike rate alone never decides this award. Equal runs share the award.", "No minimum.", runsRows);
  add("most_runs", "Most runs", "Total batter runs.", "No minimum.", runsRows);
  add("highest_score", "Highest score", "Highest individual innings; a not-out score ranks above an equal out score only for display (equal scores share).", "No minimum.", rankBy(batters, [{ get: (p) => p.highest, dir: 1 }], batVals));
  const srQ = batters.filter((p) => p.balls >= rules.minBallsForStrikeRate);
  add("best_strike_rate", "Best strike rate", "Runs x 100 / balls faced; then more runs; then shared.", `At least ${rules.minBallsForStrikeRate} balls faced.`, rankBy(srQ, [{ get: sr, dir: 1 }, { get: (p) => p.runs, dir: 1 }], batVals));
  add("most_fours", "Most fours", "Boundary fours credited to the batter.", "No minimum.", rankBy(batters.filter((p) => p.fours > 0), [{ get: (p) => p.fours, dir: 1 }], batVals));
  add("most_sixes", "Most sixes", "Boundary sixes credited to the batter.", "No minimum.", rankBy(batters.filter((p) => p.sixes > 0), [{ get: (p) => p.sixes, dir: 1 }], batVals));
  const wickRows = rankBy(bowlers.filter((p) => p.wickets > 0), [{ get: (p) => p.wickets, dir: 1 }], bowlVals);
  add("most_wickets", "Most wickets", "Wickets credited to the bowler (run outs never count).", "No minimum.", wickRows);
  const bowlQ = bowlers.filter((p) => p.bowlBalls >= rules.minBallsForEconomy);
  add(
    "best_bowler",
    "Best bowler",
    "Most wickets; then lower economy; then fewer runs conceded; still level = shared award. Run outs never count.",
    `At least ${rules.minBallsForEconomy} legal balls bowled.`,
    rankBy(bowlQ.filter((p) => p.wickets > 0), [{ get: (p) => p.wickets, dir: 1 }, { get: econ, dir: -1 }, { get: (p) => p.bowlRuns, dir: -1 }], bowlVals),
  );
  add("best_economy", "Best economy", "Runs conceded x 6 / legal balls; then more wickets; then shared.", `At least ${rules.minBallsForEconomy} legal balls bowled.`, rankBy(bowlQ, [{ get: econ, dir: -1 }, { get: (p) => p.wickets, dir: 1 }], bowlVals));
  return boards;
}

export function computePotm(m: AwardsMatch): PotmResult {
  const f = m.rules.potm;
  const rows = new Map<string, PotmResult["table"][number]>();
  const row = (playerId: string, teamId: string) => {
    let r = rows.get(playerId);
    if (!r) rows.set(playerId, (r = { playerId, teamId, runs: 0, wickets: 0, catches: 0, stumpings: 0, runOuts: 0, points: 0 }));
    return r;
  };
  for (const inn of m.innings) {
    if (inn.kind !== "regular") continue;
    for (const b of Object.values(inn.batters)) row(b.playerId, inn.battingTeamId).runs += b.runs;
    for (const b of Object.values(inn.bowlers)) row(b.playerId, inn.bowlingTeamId).wickets += b.wickets;
    for (const c of Object.values(inn.fielding)) {
      const r = row(c.playerId, inn.bowlingTeamId);
      r.catches += c.catches;
      r.stumpings += c.stumpings;
      r.runOuts += c.runOuts;
    }
  }
  const table = [...rows.values()];
  for (const r of table) r.points = r.runs * f.runPoints + r.wickets * f.wicketPoints + r.catches * f.catchPoints + r.stumpings * f.stumpingPoints + r.runOuts * f.runOutPoints;
  table.sort((a, b) => b.points - a.points || b.runs - a.runs || b.wickets - a.wickets || a.playerId.localeCompare(b.playerId));
  const top = table[0];
  const winners = top ? table.filter((r) => r.points === top.points && r.runs === top.runs && r.wickets === top.wickets).map((r) => r.playerId) : [];
  const fieldingMatters = f.catchPoints + f.stumpingPoints + f.runOutPoints > 0;
  const provisional = fieldingMatters && !m.fieldingConfirmed;
  return {
    matchId: m.id,
    winners: top && top.points > 0 ? winners : [],
    provisional,
    provisionalReason: provisional ? "Fielding contributions (catches, stumpings, run outs) have not been confirmed by the scorekeeper yet." : null,
    formula: f,
    table,
    explanation: `Points = ${f.runPoints} per run + ${f.wicketPoints} per wicket + ${f.catchPoints} per catch + ${f.stumpingPoints} per stumping + ${f.runOutPoints} per run out. Ties: higher runs, then more wickets, then shared.`,
  };
}

export function computeTournamentStats(matches: AwardsMatch[], rules: Ruleset): TournamentStats {
  const players = aggregatePlayers(matches, rules);
  const boards = buildLeaderboards(players, rules);
  const potm = matches.filter((m) => m.resultType !== "forfeit").map(computePotm);
  const tally = new Map<string, number>();
  const teamOf = new Map<string, string>(players.map((p) => [p.playerId, p.teamId]));
  for (const r of potm) if (!r.provisional) for (const w of r.winners) tally.set(w, (tally.get(w) ?? 0) + 1);
  const agg = [...tally.entries()].map(([playerId, n]) => ({ playerId, teamId: teamOf.get(playerId) ?? "", n })).sort((a, b) => b.n - a.n);
  const potmTally: LeaderRow[] = [];
  agg.forEach((a, i) => {
    const same = i > 0 && agg[i - 1].n === a.n;
    potmTally.push({ rank: same ? potmTally[i - 1].rank : i + 1, shared: same, playerId: a.playerId, teamId: a.teamId, values: { awards: a.n } });
    if (same) potmTally[i - 1].shared = true;
  });
  return { players, boards, potm, potmTally };
}
