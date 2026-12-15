import { computeTournamentStats, type AwardsMatch } from "../src/lib/engine/awards";
import { collectAdjustments, resolveOfficialResult, type ApprovedCaseEffect } from "../src/lib/engine/committee";
import { computePlacements, type PlacementFixture } from "../src/lib/engine/placements";
import { professionalUnderarmBaseline } from "../src/lib/engine/rules";
import { computeStandings, type StandingsMatch } from "../src/lib/engine/standings";
import type { DecisionCase, DerivedDoc, Fixture, MatchDoc, Tournament } from "../src/lib/domain";
import { activeRulebook, audit, casePath, matchPath, nowIso, readFixtures, readMatch, readSnapshot, readTeams, readTournament, syncIndex, tp, updateFixtures, updateMatch } from "./repo";
import { listKeys, readJson, writeJson } from "./storage";

export async function listCases(tid: string): Promise<DecisionCase[]> {
  const keys = await listKeys(tp(tid, "cases/"));
  const docs = await Promise.all(keys.map((k) => readJson<DecisionCase>(k)));
  return docs.filter((d): d is NonNullable<typeof d> => !!d).map((d) => d.data).sort((a, b) => a.proposedAt.localeCompare(b.proposedAt));
}

export const approvedEffects = (cases: DecisionCase[], matchId: string): ApprovedCaseEffect[] =>
  cases
    .filter((c) => c.matchId === matchId && c.status === "approved")
    .map((c) => ({ caseId: c.id, decidedAt: c.decidedAt ?? c.proposedAt, outcomeLabel: c.outcomeLabel, effect: c.effect, teamId: c.teamId, adjustmentPoints: c.adjustmentPoints }));

export const isOpenCase = (c: DecisionCase) => c.status === "pending" || c.status === "reopened";

/** Copies a match's status/result into the light fixture list used by public pages. */
export async function syncFixture(m: MatchDoc): Promise<void> {
  await updateFixtures(m.tournamentId, (d) => {
    const f = d.fixtures.find((x) => matchId(m.tournamentId, x.id) === m.id);
    if (!f) return;
    f.status = m.status;
    f.winnerTeamId = m.official?.winnerTeamId ?? null;
    f.resultSummary = m.official?.summary;
    f.resultType = m.official?.type;
  });
}
const matchId = (tid: string, fid: string) => `${tid}_${fid}`;

/**
 * Rebuilds the official result of a match from its calculated result + approved committee effects.
 * The calculated result and the committee ruling are both kept on the document (side by side).
 */
export async function refreshOfficialResult(mid: string): Promise<MatchDoc> {
  const { data: m0 } = await readMatch(mid);
  const cases = await listCases(m0.tournamentId);
  const eff = approvedEffects(cases, mid);
  const { data: teams } = await readTeams(m0.tournamentId);
  const names = Object.fromEntries(teams.teams.map((t) => [t.id, t.name]));
  const { data: tour } = await readTournament(m0.tournamentId);
  const rb = activeRulebook(tour);
  const snap = m0.final ? null : (await readSnapshot(mid))?.data ?? null;
  const m = await updateMatch(mid, (m) => {
    if (!m.rules && rb) {
      m.rules = rb.ruleset;
      m.rulesVersion = rb.version;
    }
    if (!m.final) m.final = { innings: snap?.state.innings ?? [] };
    m.official = resolveOfficialResult(m.calculated, eff, [m.teamAId, m.teamBId], names);
    m.adjustments = collectAdjustments(eff);
    m.correctionAuthorized = eff.some((e) => e.effect.kind === "authorize_correction");
    m.caseIds = cases.filter((c) => c.matchId === mid).map((c) => c.id);
    if (m.official) {
      m.status = m.official.type === "abandoned" ? "abandoned" : "completed";
      m.completedAt = m.completedAt ?? nowIso();
    } else if (m.calculated?.requiresCase) m.status = "result_pending";
  });
  await syncFixture(m);
  return m;
}

export async function recomputeTournament(tid: string): Promise<DerivedDoc> {
  const { data: t } = await readTournament(tid);
  const [{ data: teamsDoc }, { data: fx }, cases] = await Promise.all([readTeams(tid), readFixtures(tid), listCases(tid)]);
  const matches = (
    await Promise.all(
      fx.fixtures.map(async (f) => {
        try {
          return (await readMatch(matchId(tid, f.id))).data;
        } catch {
          return null;
        }
      }),
    )
  ).filter((m): m is MatchDoc => !!m);

  const rankingRules = activeRulebook(t, new Date(8.64e15))?.ruleset ?? t.rulebook.draft ?? professionalUnderarmBaseline();
  const teamIds = teamsDoc.teams.filter((x) => x.status === "active").map((x) => x.id);
  const countedMatches = matches.filter((m) => m.official && m.rules && m.final && ["completed", "abandoned"].includes(m.status));

  const toStandings = (m: MatchDoc): StandingsMatch => ({
    id: m.id,
    teamAId: m.teamAId,
    teamBId: m.teamBId,
    rules: m.rules!,
    result: { type: m.official!.type, winnerTeamId: m.official!.winnerTeamId, bonusPointsTo: m.official!.bonusPointsTo },
    innings: (m.final?.innings ?? []).map((i) => ({ kind: i.kind, battingTeamId: i.battingTeamId, runs: i.runs, legalBalls: i.legalBalls, oversLimit: i.oversLimit, status: i.status, endReason: i.endReason })),
    adjustments: m.adjustments,
    completedAt: m.completedAt ?? "",
  });

  const inLeague = (f: Fixture) => f.stage === "league" || f.stage === "group";
  const leagueFixtures = fx.fixtures.filter((f) => inLeague(f) && !["postponed", "cancelled"].includes(f.status));
  const unresolved = (f: Fixture) => !["completed", "abandoned"].includes(f.status);
  const leagueIncomplete = leagueFixtures.filter(unresolved).length;
  const openCases = cases.filter(isOpenCase).length;

  const leagueMatches = countedMatches.filter((m) => {
    const f = fx.fixtures.find((x) => matchId(tid, x.id) === m.id);
    return f && inLeague(f);
  });
  const standings = computeStandings(teamIds, leagueMatches.map(toStandings), rankingRules, { incompleteFixtures: leagueIncomplete, openCases });

  // Separate group tables for group + knockout formats.
  const groups = [...new Set(fx.fixtures.filter((f) => f.stage === "group" && f.group).map((f) => f.group as string))].sort();
  const groupStandings = groups.map((g) => {
    const gf = fx.fixtures.filter((f) => f.stage === "group" && f.group === g);
    const ids = [...new Set(gf.flatMap((f) => [f.teamAId, f.teamBId]))];
    const ms = leagueMatches.filter((m) => gf.some((f) => matchId(tid, f.id) === m.id));
    return { group: g, standings: computeStandings(ids, ms.map(toStandings), rankingRules, { incompleteFixtures: gf.filter(unresolved).length, openCases }) };
  });

  const awardMatches: AwardsMatch[] = countedMatches.map((m) => ({
    id: m.id,
    teamAId: m.teamAId,
    teamBId: m.teamBId,
    resultType: m.official!.type,
    fieldingConfirmed: m.fieldingConfirmed,
    innings: m.final!.innings,
    rules: m.rules!,
  }));
  const stats = computeTournamentStats(awardMatches, rankingRules);

  const pf: PlacementFixture[] = fx.fixtures
    .filter((f) => !["postponed", "cancelled"].includes(f.status))
    .map((f) => {
      const m = matches.find((x) => x.id === matchId(tid, f.id));
      return { id: f.id, stage: f.stage, teamAId: f.teamAId, teamBId: f.teamBId, finished: !!m?.official, resolved: !!m?.official, winnerTeamId: m?.official?.winnerTeamId ?? null, resultType: m?.official?.type ?? null };
    });
  const placements = computePlacements(rankingRules.format, pf, standings.rows, { leagueIncomplete, openCases });

  const doc: DerivedDoc = {
    schemaVersion: 1,
    tournamentId: tid,
    computedAt: nowIso(),
    standings,
    groupStandings,
    stats,
    placements,
    provisional: standings.provisional || placements.provisional || openCases > 0,
  };
  await writeJson(tp(tid, "standings.json"), doc);
  await syncIndex(t, placements.champions);
  return doc;
}

/** Marks a tournament completed once every non-cancelled fixture has a final outcome. */
export async function assertReadyToComplete(t: Tournament): Promise<string[]> {
  const { data: fx } = await readFixtures(t.id);
  const problems: string[] = [];
  for (const f of fx.fixtures) if (!["completed", "abandoned", "cancelled", "postponed"].includes(f.status)) problems.push(`A fixture (${f.round ?? f.stage}) is still ${f.status.replaceAll("_", " ")}.`);
  const open = (await listCases(t.id)).filter(isOpenCase).length;
  if (open) problems.push(`${open} committee case(s) are still open.`);
  return problems;
}

export { audit, casePath, matchPath };
