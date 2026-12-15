import { computePotm } from "../src/lib/engine/awards";
import { summarizeRuleset } from "../src/lib/engine/rules";
import type { Fixture, Team, Tournament } from "../src/lib/domain";
import type { SessionUser } from "./auth";
import { listCases } from "./competition";
import { json, notFound, route } from "./http";
import { canManageTournament, committeeMember } from "./perm";
import { activeRulebook, readDerived, readFixtures, readIndex, readMatch, readSnapshot, readTeams, readTournamentAny } from "./repo";
import { stripPrivate } from "./routesTournament";

const SHORT = { "Cache-Control": "public, s-maxage=3, stale-while-revalidate=6" };
const NONE = { "Cache-Control": "no-store" };

/** A tournament is visible to the public once published, unless it is private/deleted. Staff see more. */
function visibleTo(t: Tournament, u: SessionUser | null): boolean {
  if (t.status === "deleted") return !!u && canManageTournament(u, t);
  if (canManageTournament(u, t) || committeeMember(u, t)) return true;
  if (t.status === "draft") return false;
  return t.visibility === "public";
}

const teamPublic = (t: Team) => {
  const s = stripPrivate(t);
  return { id: s.id, name: s.name, shortCode: s.shortCode, color: s.color, badgeUrl: s.badgeUrl, status: s.status, captainPlayerId: s.captainPlayerId, players: s.players.filter((p) => p.rosterStatus === "active").map((p) => ({ id: p.id, fullName: p.fullName, displayName: p.displayName || p.fullName, jersey: p.jersey ?? null, battingStyle: p.battingStyle, bowlingStyle: p.bowlingStyle, photoUrl: p.photoUrl })) };
};
const teamMini = (t: Team | undefined) => (t ? { id: t.id, name: t.name, shortCode: t.shortCode, color: t.color } : null);

async function findTournament(ref: string, u: SessionUser | null): Promise<Tournament> {
  const idx = await readIndex();
  const e = idx.find((x) => x.id === ref || x.slug === ref);
  if (!e) throw notFound("That tournament");
  const t = (await readTournamentAny(e.id))?.data;
  if (!t || !visibleTo(t, u)) throw notFound("That tournament");
  return t;
}

export const publicRoutes = [
  route(
    "GET",
    "/public/home",
    async ({ user }) => {
      const idx = (await readIndex()).filter((e) => e.visibility === "public" && ["published", "in_progress", "completed", "archived"].includes(e.status));
      idx.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      const live: unknown[] = [];
      const upcoming: unknown[] = [];
      const results: unknown[] = [];
      for (const e of idx.slice(0, 20)) {
        const [{ data: fx }, { data: td }] = await Promise.all([readFixtures(e.id), readTeams(e.id)]);
        const tm = (id: string) => teamMini(td.teams.find((x) => x.id === id));
        const item = (f: Fixture) => ({ tournamentId: e.id, tournamentName: e.name, tournamentSlug: e.slug, matchId: `${e.id}_${f.id}`, fixture: f, teamA: tm(f.teamAId), teamB: tm(f.teamBId) });
        for (const f of fx.fixtures) {
          if (["live", "innings_break"].includes(f.status) && live.length < 12) {
            const snap = await readSnapshot(`${e.id}_${f.id}`);
            live.push({ ...item(f), view: snap?.data.view ?? null, updatedAt: snap?.data.updatedAt ?? null });
          } else if (f.status === "scheduled" && Date.parse(f.scheduledAt) > Date.now() - 3 * 3600_000) upcoming.push(item(f));
          else if (["completed", "abandoned"].includes(f.status)) results.push(item(f));
        }
      }
      const byDate = (a: any, b: any) => a.fixture.scheduledAt.localeCompare(b.fixture.scheduledAt);
      upcoming.sort(byDate);
      results.sort((a, b) => byDate(b, a));
      return json({ tournaments: idx, live, upcoming: upcoming.slice(0, 12), results: results.slice(0, 12), now: new Date().toISOString() }, 200, SHORT);
    },
    { public: true },
  ),

  route(
    "GET",
    "/public/tournaments/:ref",
    async ({ params, user }) => {
      const t = await findTournament(params.ref, user);
      const [{ data: td }, { data: fx }, derived, cases] = await Promise.all([readTeams(t.id), readFixtures(t.id), readDerived(t.id), listCases(t.id)]);
      const rb = activeRulebook(t);
      const latest = activeRulebook(t, new Date(8.64e15));
      return json(
        {
          tournament: { id: t.id, slug: t.slug, name: t.name, season: t.season, description: t.description, organizerName: t.organizerName, visibility: t.visibility, startDate: t.startDate, endDate: t.endDate, venues: t.venues, location: t.location, timezone: t.timezone, logoUrl: t.logoUrl, bannerUrl: t.bannerUrl, status: t.status, startedAt: t.startedAt, completedAt: t.completedAt, retention: { policy: t.retention.policy, archivedAt: t.retention.archivedAt, expiresAt: t.retention.expiresAt ?? null } },
          rules: (rb ?? latest) ? { version: (rb ?? latest)!.version, ruleset: (rb ?? latest)!.ruleset, summary: summarizeRuleset((rb ?? latest)!.ruleset), history: t.rulebook.versions.map((v) => ({ version: v.version, approvedAt: v.approvedAt, reason: v.reason, scope: v.scope, effectiveFrom: v.effectiveFrom })) } : { version: null, ruleset: t.rulebook.draft, summary: summarizeRuleset(t.rulebook.draft), history: [], draft: true },
          committee: { members: t.committee.members.map((m) => ({ name: m.name, role: m.role })), quorum: t.committee.quorum, threshold: t.committee.threshold, chairCastingVote: t.committee.chairCastingVote, allowAbstain: t.committee.allowAbstain, recuseInvolved: t.committee.recuseInvolved },
          teams: td.teams.map(teamPublic),
          fixtures: fx.fixtures.map(({ scorekeeperId: _s, ...f }) => f),
          derived,
          rulings: cases.filter((c) => c.status === "approved").map((c) => ({ matchId: c.matchId, caseType: c.caseType, outcomeLabel: c.outcomeLabel, ruleRef: c.ruleRef, reason: c.finalReason ?? "", decidedAt: c.decidedAt, teamId: c.teamId })),
          openCases: cases.filter((c) => c.status === "pending" || c.status === "reopened").length,
        },
        200,
        t.visibility === "public" && t.status !== "draft" ? SHORT : NONE,
      );
    },
    { public: true },
  ),

  route(
    "GET",
    "/matches/:id/live",
    async ({ params, user }) => {
      const { data: m } = await readMatch(params.id);
      const t = (await readTournamentAny(m.tournamentId))?.data;
      if (!t || !visibleTo(t, user)) throw notFound("That match");
      const [{ data: td }, snap, cases] = await Promise.all([readTeams(t.id), readSnapshot(m.id), listCases(t.id)]);
      const teams = td.teams.filter((x) => [m.teamAId, m.teamBId].includes(x.id)).map(teamPublic);
      const rulings = cases.filter((c) => c.matchId === m.id && c.status === "approved").map((c) => ({ caseType: c.caseType, outcomeLabel: c.outcomeLabel, reason: c.finalReason ?? "", decidedAt: c.decidedAt }));
      return json(
        {
          matchId: m.id,
          tournament: { id: t.id, slug: t.slug, name: t.name, timezone: t.timezone },
          status: m.status,
          scheduledAt: m.scheduledAt,
          venue: m.venue,
          overs: m.overs,
          toss: m.toss,
          teams,
          view: snap?.data.view ?? null,
          version: snap?.data.version ?? 0,
          updatedAt: snap?.data.updatedAt ?? null,
          official: m.official,
          pendingCase: cases.some((c) => c.matchId === m.id && (c.status === "pending" || c.status === "reopened")),
          rulings,
          serverTime: new Date().toISOString(),
        },
        200,
        t.visibility === "public" && t.status !== "draft" ? { "Cache-Control": "public, s-maxage=2, stale-while-revalidate=4" } : NONE,
      );
    },
    { public: true },
  ),

  route(
    "GET",
    "/matches/:id/scorecard",
    async ({ params, user }) => {
      const { data: m } = await readMatch(params.id);
      const t = (await readTournamentAny(m.tournamentId))?.data;
      if (!t || !visibleTo(t, user)) throw notFound("That match");
      const [{ data: td }, snap, cases] = await Promise.all([readTeams(t.id), readSnapshot(m.id), listCases(t.id)]);
      const innings = m.final?.innings ?? snap?.data.state.innings ?? [];
      const rules = m.rules ?? activeRulebook(t)?.ruleset ?? t.rulebook.draft;
      const potm = innings.length ? computePotm({ id: m.id, teamAId: m.teamAId, teamBId: m.teamBId, resultType: m.official?.type ?? "win", fieldingConfirmed: m.fieldingConfirmed, innings, rules }) : null;
      const finished = !!m.official;
      return json(
        {
          matchId: m.id,
          tournament: { id: t.id, slug: t.slug, name: t.name },
          status: m.status,
          scheduledAt: m.scheduledAt,
          venue: m.venue,
          stage: m.stage,
          toss: m.toss,
          officials: m.officials,
          xi: m.xi,
          teams: td.teams.filter((x) => [m.teamAId, m.teamBId].includes(x.id)).map(teamPublic),
          innings,
          calculated: m.calculated,
          official: m.official,
          // Calculated result and the committee ruling are shown side by side when they differ.
          rulings: cases.filter((c) => c.matchId === m.id && c.status === "approved").map((c) => ({ caseType: c.caseType, outcomeLabel: c.outcomeLabel, ruleRef: c.ruleRef, reason: c.finalReason ?? "", decidedAt: c.decidedAt })),
          potm: potm && finished ? { winners: potm.winners, provisional: potm.provisional, provisionalReason: potm.provisionalReason, table: potm.table.slice(0, 8), explanation: potm.explanation } : null,
          rulesVersion: m.rulesVersion,
          adjustments: m.adjustments.map((a) => ({ teamId: a.teamId, points: a.points, reason: a.reason })),
          serverTime: new Date().toISOString(),
        },
        200,
        t.visibility === "public" && t.status !== "draft" ? SHORT : NONE,
      );
    },
    { public: true },
  ),
];
