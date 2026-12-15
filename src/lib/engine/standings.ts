import type { Ruleset, TieBreakKey } from "./rules";
import type { InningsEndReason, InningsKind, ResultType } from "./types";

/* ------------------------------------------------------------------ *
 * Points table, net run rate and explainable ranking.
 * Every number is an integer count of runs / legal balls until the very
 * last formatting step.
 * ------------------------------------------------------------------ */

export interface StandingsInnings {
  kind: InningsKind;
  battingTeamId: string;
  runs: number;
  legalBalls: number;
  oversLimit: number;
  status: "in_progress" | "completed";
  endReason?: InningsEndReason;
}

export interface StandingsMatch {
  id: string;
  teamAId: string;
  teamBId: string;
  /** Rules that were in force for THIS match - completed matches are never rescored under a later version. */
  rules: Ruleset;
  result: {
    type: ResultType;
    winnerTeamId: string | null;
    bonusPointsTo: string | null;
  };
  innings: StandingsInnings[];
  adjustments: { teamId: string; points: number; reason: string }[];
  completedAt: string;
}

export interface StandingRow {
  teamId: string;
  rank: number;
  shared: boolean;
  played: number;
  won: number;
  lost: number;
  tied: number;
  noResult: number;
  points: number;
  bonusPoints: number;
  adjustment: number;
  runsFor: number;
  ballsFaced: number;
  runsAgainst: number;
  ballsBowled: number;
  /** NRR = runsFor*6/ballsFaced - runsAgainst*6/ballsBowled (0 when no balls). */
  nrr: number;
  form: ("W" | "L" | "T" | "N")[];
  headToHeadWins: number | null;
  /** Why this team sits where it does. */
  explanation: string;
  decidedBy: TieBreakKey | null;
}

export interface Standings {
  rows: StandingRow[];
  tieBreakOrder: TieBreakKey[];
  provisional: boolean;
  provisionalReasons: string[];
  decimals: number;
  nrrNote: string;
}

const NO_NRR: ResultType[] = ["no_result", "abandoned", "forfeit"];

function ballsFacedFor(inn: StandingsInnings, rules: Ruleset): number {
  if (inn.endReason === "all_out" && rules.nrr.allOutUsesFullQuota) return inn.oversLimit * 6;
  return inn.legalBalls;
}

interface Acc {
  teamId: string;
  played: number;
  won: number;
  lost: number;
  tied: number;
  noResult: number;
  points: number;
  bonusPoints: number;
  adjustment: number;
  runsFor: number;
  ballsFaced: number;
  runsAgainst: number;
  ballsBowled: number;
  form: ("W" | "L" | "T" | "N")[];
}

export function nrrOf(runsFor: number, ballsFaced: number, runsAgainst: number, ballsBowled: number): number {
  const f = ballsFaced > 0 ? (runsFor * 6) / ballsFaced : 0;
  const a = ballsBowled > 0 ? (runsAgainst * 6) / ballsBowled : 0;
  return f - a;
}

export function computeStandings(
  teamIds: string[],
  matches: StandingsMatch[],
  rankingRules: Ruleset,
  opts: { incompleteFixtures?: number; openCases?: number } = {},
): Standings {
  const acc = new Map<string, Acc>(
    teamIds.map((id) => [id, { teamId: id, played: 0, won: 0, lost: 0, tied: 0, noResult: 0, points: 0, bonusPoints: 0, adjustment: 0, runsFor: 0, ballsFaced: 0, runsAgainst: 0, ballsBowled: 0, form: [] }]),
  );
  const ordered = [...matches].sort((a, b) => a.completedAt.localeCompare(b.completedAt));
  for (const m of ordered) {
    const r = m.rules;
    const sides = [m.teamAId, m.teamBId];
    if (!sides.every((t) => acc.has(t))) continue;
    const res = m.result;
    for (const t of sides) {
      const a = acc.get(t)!;
      const other = t === m.teamAId ? m.teamBId : m.teamAId;
      const won = res.winnerTeamId === t;
      const lost = res.winnerTeamId === other;
      switch (res.type) {
        case "win":
        case "awarded_win":
          a.played += 1;
          if (won) { a.won += 1; a.points += r.pointsWin; a.form.push("W"); }
          else { a.lost += 1; a.points += r.pointsLoss; a.form.push("L"); }
          break;
        case "forfeit":
          if (r.forfeitCountsAsPlayed) a.played += 1;
          if (won) { a.won += 1; a.points += r.forfeitWinnerPoints; a.form.push("W"); }
          else if (lost) { a.lost += 1; a.points += r.pointsLoss - r.forfeitLoserPenalty; a.form.push("L"); }
          break;
        case "tie":
          a.played += 1; a.tied += 1; a.points += r.pointsTie; a.form.push("T");
          break;
        case "no_result":
        case "abandoned":
          a.played += 1; a.noResult += 1; a.points += r.pointsNoResult; a.form.push("N");
          break;
      }
      if (res.bonusPointsTo === t) {
        a.points += r.bonus.points;
        a.bonusPoints += r.bonus.points;
      }
    }
    for (const adj of m.adjustments) {
      const a = acc.get(adj.teamId);
      if (a) { a.points += adj.points; a.adjustment += adj.points; }
    }
    // Net run rate: only matches that were actually played to a conclusion.
    const reg = m.innings.filter((i) => i.kind === "regular");
    if (!NO_NRR.includes(res.type) && reg.length === 2 && reg.every((i) => i.status === "completed")) {
      for (const t of sides) {
        const mine = reg.find((i) => i.battingTeamId === t);
        const theirs = reg.find((i) => i.battingTeamId !== t);
        if (!mine || !theirs) continue;
        const a = acc.get(t)!;
        a.runsFor += mine.runs;
        a.ballsFaced += ballsFacedFor(mine, r);
        a.runsAgainst += theirs.runs;
        a.ballsBowled += ballsFacedFor(theirs, r);
      }
    }
  }

  // ---- head-to-head: wins of a team over the other members of a group ----
  const h2h = (teamId: string, group: string[]) =>
    ordered.filter((m) => m.result.winnerTeamId === teamId && group.includes(m.teamAId) && group.includes(m.teamBId) && ["win", "awarded_win", "forfeit"].includes(m.result.type)).length;

  const rowsByTeam = new Map<string, StandingRow>();
  for (const a of acc.values()) {
    rowsByTeam.set(a.teamId, {
      ...a,
      rank: 0,
      shared: false,
      nrr: nrrOf(a.runsFor, a.ballsFaced, a.runsAgainst, a.ballsBowled),
      headToHeadWins: null,
      explanation: "",
      decidedBy: null,
    });
  }

  const order = rankingRules.tieBreakOrder;
  const decimals = rankingRules.nrr.decimals;
  const value = (row: StandingRow, key: TieBreakKey, group: string[]): number => {
    switch (key) {
      case "points": return row.points;
      case "nrr": return Math.round(row.nrr * 1e9) / 1e9;
      case "wins": return row.won;
      case "head_to_head": return h2h(row.teamId, group);
      case "runs_scored": return row.runsFor;
      case "fewest_losses": return -row.lost;
      case "fewest_runs_conceded": return -row.runsAgainst;
    }
  };
  const show = (row: StandingRow, key: TieBreakKey, v: number): string => {
    switch (key) {
      case "points": return `${v} pts`;
      case "nrr": return `NRR ${v > 0 ? "+" : ""}${v.toFixed(decimals)}`;
      case "wins": return `${v} win${v === 1 ? "" : "s"}`;
      case "head_to_head": return `${v} head-to-head win${v === 1 ? "" : "s"}`;
      case "runs_scored": return `${v} runs scored`;
      case "fewest_losses": return `${-v} loss${v === -1 ? "" : "es"}`;
      case "fewest_runs_conceded": return `${-v} runs conceded`;
    }
  };

  const ranked: StandingRow[] = [];
  const split = (group: StandingRow[], keys: TieBreakKey[], startRank: number, reasonSoFar: string) => {
    if (group.length === 1) {
      const row = group[0];
      row.rank = startRank;
      row.explanation = row.explanation || reasonSoFar || "Only team at this position.";
      ranked.push(row);
      return;
    }
    if (!keys.length) {
      for (const row of group) {
        row.rank = startRank;
        row.shared = true;
        row.explanation = `Level with ${group.filter((g) => g !== row).length} other team(s) on every tie-break (${order.map((k) => k.replaceAll("_", " ")).join(", ")}) - shared rank.`;
        ranked.push(row);
      }
      return;
    }
    const [key, ...rest] = keys;
    const ids = group.map((g) => g.teamId);
    const scored = group.map((row) => ({ row, v: value(row, key, ids) }));
    scored.sort((x, y) => y.v - x.v);
    const buckets: { v: number; rows: StandingRow[] }[] = [];
    for (const s of scored) {
      const last = buckets[buckets.length - 1];
      if (last && last.v === s.v) last.rows.push(s.row);
      else buckets.push({ v: s.v, rows: [s.row] });
    }
    let rank = startRank;
    for (const b of buckets) {
      if (buckets.length > 1) {
        for (const row of b.rows) {
          row.decidedBy = key;
          if (key === "head_to_head") row.headToHeadWins = b.v;
          const best = buckets[0];
          const worst = buckets[buckets.length - 1];
          const cmp = b !== best ? ` vs ${show(row, key, best.v)} for the leader of this group` : ` vs ${show(row, key, worst.v)} for the lowest`;
          row.explanation = `${b === best ? "Ahead" : "Behind"} on ${key.replaceAll("_", " ")}: ${show(row, key, b.v)}${cmp}.`;
        }
      }
      split(b.rows, rest, rank, reasonSoFar);
      rank += b.rows.length;
    }
  };
  split([...rowsByTeam.values()], order, 1, "");

  // A team that was never separated and sits alone keeps a neutral explanation; tidy shared ranks.
  const rows = ranked.sort((a, b) => a.rank - b.rank || a.teamId.localeCompare(b.teamId));
  const reasons: string[] = [];
  if (opts.incompleteFixtures) reasons.push(`${opts.incompleteFixtures} scheduled match${opts.incompleteFixtures === 1 ? " is" : "es are"} still to be completed.`);
  if (opts.openCases) reasons.push(`${opts.openCases} committee case${opts.openCases === 1 ? " is" : "s are"} still open and could change the result.`);
  return {
    rows,
    tieBreakOrder: order,
    provisional: reasons.length > 0,
    provisionalReasons: reasons,
    decimals,
    nrrNote: `NRR = (runs scored x 6 / legal balls faced) - (runs conceded x 6 / legal balls bowled). ${rankingRules.nrr.allOutUsesFullQuota ? "When a team is all out, the full overs quota is used as the balls faced. " : "Actual balls faced are used, even when all out. "}For an innings that ended by reaching the target, actual balls are used. No-result, abandoned and forfeited matches are excluded. Super overs are excluded.`,
  };
}
