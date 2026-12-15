import { z } from "zod";
import { ROLES } from "../src/lib/domain";
import { createUser, getSessionUser, loadUsers, login, sessionCookie, toPublicUser, updateUser, verifyPassword } from "./auth";
import { ApiError, bad, clientIp, forbidden, json, rateLimit, readBody, route, zId, zName } from "./http";
import { requireRole, requireUser } from "./perm";
import { readFixtures, readIndex, readTeams, readTournamentAny } from "./repo";
import { listCases, isOpenCase } from "./competition";
import { evaluateVotes } from "../src/lib/engine/committee";

export const authRoutes = [
  route(
    "POST",
    "/auth/login",
    async ({ req }) => {
      const body = await readBody(req, z.object({ email: z.string().email().max(160), password: z.string().min(1).max(200) }));
      rateLimit(`login:${clientIp(req)}`, 20, 15 * 60_000);
      rateLimit(`login-email:${body.email.toLowerCase()}`, 8, 15 * 60_000);
      const { token, user } = await login(body.email, body.password);
      return json({ user }, 200, { "Cache-Control": "no-store", "Set-Cookie": sessionCookie(token, req) });
    },
    { public: true },
  ),
  route("POST", "/auth/logout", async ({ req }) => json({ ok: true }, 200, { "Cache-Control": "no-store", "Set-Cookie": sessionCookie(null, req) }), { public: true }),
  route("GET", "/auth/me", async ({ req }) => {
    const u = await getSessionUser(req);
    return { user: u };
  }, { public: true }),
  route("POST", "/auth/password", async ({ req, user }) => {
    const u = requireUser(user);
    const body = await readBody(req, z.object({ current: z.string().max(200), next: z.string().max(200) }));
    const rec = (await loadUsers(true)).find((x) => x.id === u.id);
    if (!rec || !(await verifyPassword(body.current, rec.passwordHash))) throw bad("BAD_PASSWORD", "Your current password is not correct.");
    await updateUser(u.id, { password: body.next });
    return { ok: true };
  }),

  /* ---- user directory ---- */
  route("GET", "/users", async ({ user }) => {
    requireRole(user, "admin", "organizer");
    return { users: (await loadUsers(true)).map(toPublicUser) };
  }),
  route("POST", "/users", async ({ req, user }) => {
    const u = requireRole(user, "admin", "organizer");
    const body = await readBody(req, z.object({ email: z.string().email().max(160), name: zName(80), role: z.enum(ROLES as [string, ...string[]]), password: z.string().max(200) }));
    if (u.role === "organizer" && !["scorekeeper", "committee", "captain"].includes(body.role)) throw forbidden("Organizers can add scorekeepers, committee members and captains.");
    const created = await createUser({ ...body, role: body.role as (typeof ROLES)[number] });
    return { user: toPublicUser(created) };
  }),
  route("PATCH", "/users/:id", async ({ req, params, user }) => {
    const u = requireRole(user, "admin");
    const body = await readBody(req, z.object({ name: zName(80).optional(), role: z.enum(ROLES as [string, ...string[]]).optional(), disabled: z.boolean().optional(), password: z.string().max(200).optional() }));
    if (params.id === u.id && (body.disabled || (body.role && body.role !== "admin"))) throw bad("SELF_LOCKOUT", "You cannot disable or demote your own account.");
    const out = await updateUser(zId.parse(params.id), { ...body, role: body.role as (typeof ROLES)[number] | undefined });
    return { user: toPublicUser(out) };
  }),

  /* ---- role-specific home ---- */
  route("GET", "/dashboard", async ({ user }) => {
    const u = requireUser(user);
    const idx = (await readIndex()).filter((e) => e.status !== "deleted" || u.role === "admin");
    const tournaments: unknown[] = [];
    const myMatches: unknown[] = [];
    const proposals: unknown[] = [];
    const caseVotes: unknown[] = [];
    const myTeams: unknown[] = [];
    const openItems: { tournamentId: string; tournamentName: string; kind: string; message: string }[] = [];
    for (const e of idx) {
      const t = (await readTournamentAny(e.id))?.data;
      if (!t) continue;
      const manages = u.role === "admin" || (u.role === "organizer" && (t.organizerId === u.id || t.coOrganizerIds.includes(u.id)));
      const member = t.committee.members.find((m) => m.userId === u.id);
      if (manages) tournaments.push({ ...e, retention: t.retention, setupStep: t.setupStep });
      if ((manages || member) && t.status !== "deleted") {
        for (const p of t.rulebook.proposals.filter((x) => x.status === "pending")) {
          const mine = p.votes.some((v) => v.memberId === u.id);
          proposals.push({ tournamentId: t.id, tournamentName: t.name, proposal: { id: p.id, kind: p.kind, reason: p.reason, proposedByName: p.proposedByName, proposedAt: p.proposedAt, votes: member ? p.votes.length : p.votes.length }, canVote: !!member && member.role !== "observer" && !mine, voted: mine });
        }
      }
      if (t.status === "archived" && manages && t.retention.expiresAt && Date.parse(t.retention.expiresAt) - Date.now() < 30 * 86400_000)
        openItems.push({ tournamentId: t.id, tournamentName: t.name, kind: "retention", message: `Archive expires on ${t.retention.expiresAt.slice(0, 10)}. Extend or export it.` });
      if (manages || member) {
        const cases = (await listCases(t.id)).filter(isOpenCase);
        for (const c of cases) {
          const ev = evaluateVotes(t.committee, c.votes, c.involvedUserIds);
          const voted = c.votes.some((v) => v.memberId === u.id);
          const eligible = !!member && member.role !== "observer" && !(t.committee.recuseInvolved && c.involvedUserIds.includes(u.id));
          caseVotes.push({ tournamentId: t.id, tournamentName: t.name, case: { id: c.id, matchId: c.matchId, caseType: c.caseType, outcomeLabel: c.outcomeLabel, proposedByName: c.proposedByName, notes: c.notes }, canVote: eligible && !voted, voted, evaluation: ev });
        }
      }
      if (["scorekeeper", "organizer", "admin"].includes(u.role) && ["published", "in_progress"].includes(t.status)) {
        const [{ data: fx }, { data: td }] = await Promise.all([readFixtures(t.id), readTeams(t.id)]);
        for (const f of fx.fixtures.filter((x) => x.scorekeeperId === u.id && !["completed", "abandoned", "cancelled"].includes(x.status))) {
          const a = td.teams.find((x) => x.id === f.teamAId);
          const b = td.teams.find((x) => x.id === f.teamBId);
          myMatches.push({ matchId: `${t.id}_${f.id}`, tournamentId: t.id, tournamentName: t.name, fixture: f, teamA: a ? { id: a.id, name: a.name, shortCode: a.shortCode } : null, teamB: b ? { id: b.id, name: b.name, shortCode: b.shortCode } : null });
        }
      }
      if (u.role === "captain" && t.status !== "draft" && t.status !== "deleted") {
        const { data: td } = await readTeams(t.id);
        const mine = td.teams.filter((x) => x.captainUserId === u.id);
        if (mine.length) {
          const { data: fx } = await readFixtures(t.id);
          for (const team of mine) myTeams.push({ tournamentId: t.id, tournamentName: t.name, tournamentSlug: t.slug, team: { id: team.id, name: team.name, shortCode: team.shortCode }, fixtures: fx.fixtures.filter((f) => f.teamAId === team.id || f.teamBId === team.id).map(({ scorekeeperId: _s, ...f }) => f), teams: td.teams.map((x) => ({ id: x.id, name: x.name, shortCode: x.shortCode })) });
        }
      }
    }
    myMatches.sort((a: any, b: any) => a.fixture.scheduledAt.localeCompare(b.fixture.scheduledAt));
    return { user: u, tournaments, myMatches, proposals, caseVotes, myTeams, openItems };
  }),
];

export { ApiError };
