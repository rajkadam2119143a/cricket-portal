// @vitest-environment node
import { rmSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const PREFIX = `test-${Date.now()}`;
process.env.PORTAL_LOCAL_STORAGE = "1";
process.env.PORTAL_PREFIX = PREFIX;
process.env.ADMIN_EMAIL = "admin@example.com";
process.env.ADMIN_PASSWORD = "correct-horse-battery";
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret-123456";
process.env.CRON_SECRET = "cron-secret";

let handle: (req: Request) => Promise<Response>;
beforeAll(async () => {
  ({ handle } = await import("../server/index"));
});
afterAll(() => rmSync(path.resolve(process.cwd(), ".data", PREFIX), { recursive: true, force: true }));

async function call(method: string, p: string, body?: unknown, cookie?: string, extra: Record<string, string> = {}) {
  const headers: Record<string, string> = { origin: "http://localhost", "x-forwarded-host": "localhost", "content-type": "application/json", ...extra };
  if (cookie) headers.cookie = cookie;
  const res = await handle(new Request(`http://localhost/api${p}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  const text = await res.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data, cookie: res.headers.get("set-cookie")?.split(";")[0] };
}
let n = 0;
const key = () => `idem-${Date.now()}-${n++}-xxxxxxxx`;

describe("tournament lifecycle through the API", () => {
  const S: Record<string, any> = {};

  it("rejects writes without a session and cross-site writes", async () => {
    expect((await call("POST", "/tournaments", { name: "x" })).status).toBe(401);
    const bad = await handle(new Request("http://localhost/api/auth/login", { method: "POST", headers: { origin: "http://evil.example", "x-forwarded-host": "localhost", "content-type": "application/json" }, body: "{}" }));
    expect(bad.status).toBe(403);
  });

  it("bootstraps the admin and creates staff accounts", async () => {
    const wrong = await call("POST", "/auth/login", { email: "admin@example.com", password: "nope-nope-nope" });
    expect(wrong.status).toBe(401);
    const r = await call("POST", "/auth/login", { email: "admin@example.com", password: "correct-horse-battery" });
    expect(r.status).toBe(200);
    S.admin = r.cookie;
    for (const [k, role] of [["sk", "scorekeeper"], ["c1", "committee"], ["c2", "committee"], ["cap", "captain"]] as const) {
      const u = await call("POST", "/users", { email: `${k}@example.com`, name: `User ${k}`, role, password: "password-1234567" }, S.admin);
      expect(u.status).toBe(200);
      S[`${k}Id`] = u.data.user.id;
      S[k] = (await call("POST", "/auth/login", { email: `${k}@example.com`, password: "password-1234567" })).cookie;
    }
    const me = await call("GET", "/auth/me", undefined, S.admin);
    S.adminId = me.data.user.id;
  });

  it("creates a tournament, configures governance, rules, teams and fixtures", async () => {
    const t = await call("POST", "/tournaments", { name: "Test Cup", season: "2026", startDate: "2026-02-01", endDate: "2026-02-10", venues: ["Ground 1"], location: "Pune" }, S.admin);
    expect(t.status).toBe(200);
    S.tid = t.data.tournament.id;

    const gov = await call("PATCH", `/tournaments/${S.tid}`, { committee: { members: [{ userId: S.adminId, name: "Admin", role: "chair" }, { userId: S.c1Id, name: "C1", role: "voting" }, { userId: S.c2Id, name: "C2", role: "voting" }], quorum: 2, threshold: "majority", chairCastingVote: true, allowAbstain: true, recuseInvolved: true } }, S.admin);
    expect(gov.status).toBe(200);

    const bad = await call("PUT", `/tournaments/${S.tid}/rules/draft`, { ruleset: { oversPerInnings: 1, playingXI: 3, squadMax: 5, maxOversPerBowler: 1, tiePolicy: "tie", bowlerCreditDismissals: ["bowled", "run_out"] } }, S.admin);
    expect(bad.data.issues.some((i: any) => i.code === "RUNOUT_BOWLER_CREDIT")).toBe(true);
    const rejected = await call("POST", `/tournaments/${S.tid}/rules/proposals`, { reason: "x" }, S.admin);
    expect(rejected.status).toBe(422);
    expect(rejected.data.code).toBe("RULES_INVALID");

    const ok = await call("PUT", `/tournaments/${S.tid}/rules/draft`, { ruleset: { oversPerInnings: 1, playingXI: 3, squadMax: 5, maxOversPerBowler: 1, tiePolicy: "tie" } }, S.admin);
    expect(ok.data.issues.filter((i: any) => i.level === "error")).toEqual([]);

    const mkTeam = (name: string, code: string, pfx: string) => ({ name, shortCode: code, players: ["A", "B", "C", "D"].map((x, i) => ({ fullName: `${pfx} ${x}`, displayName: `${pfx}${x}`, jersey: i + 1, contact: { phone: "9999999999" } })), contact: { email: "private@example.com" } });
    const dup = await call("PUT", `/tournaments/${S.tid}/teams`, { teams: [mkTeam("Lions", "LIO", "L"), mkTeam("Lions", "LIO", "M")] }, S.admin);
    expect(dup.status).toBe(422);
    const teams = await call("PUT", `/tournaments/${S.tid}/teams`, { teams: [{ ...mkTeam("Lions", "LIO", "L"), captainUserId: S.capId }, mkTeam("Tigers", "TIG", "T")] }, S.admin);
    expect(teams.status).toBe(200);
    S.teams = teams.data.teams;

    const gen = await call("POST", `/tournaments/${S.tid}/fixtures/generate`, { startAt: "2026-02-01T10:00:00.000Z", venue: "Ground 1" }, S.admin);
    expect(gen.status).toBe(200);
    expect(gen.data.fixtures).toHaveLength(1);
    S.fid = gen.data.fixtures[0].id;
    S.mid = `${S.tid}_${S.fid}`;
    const pa = await call("PATCH", `/tournaments/${S.tid}/fixtures/${S.fid}`, { scorekeeperId: S.skId }, S.admin);
    expect(pa.data.fixture.scorekeeperName).toBe("User sk");
  });

  it("approves the rulebook only through committee votes, then publishes", async () => {
    const notReady = await call("POST", `/tournaments/${S.tid}/publish`, { confirm: true }, S.admin);
    expect(notReady.status).toBe(422);
    const p = await call("POST", `/tournaments/${S.tid}/rules/proposals`, { reason: "Initial rulebook" }, S.admin);
    expect(p.status).toBe(200);
    S.pid = p.data.proposal.id;
    expect((await call("POST", `/tournaments/${S.tid}/rules/proposals/${S.pid}/votes`, { vote: "approve" }, S.sk)).status).toBe(403);
    const v1 = await call("POST", `/tournaments/${S.tid}/rules/proposals/${S.pid}/votes`, { vote: "approve" }, S.c1);
    expect(v1.data.proposal.status).toBe("pending");
    const v2 = await call("POST", `/tournaments/${S.tid}/rules/proposals/${S.pid}/votes`, { vote: "approve" }, S.c2);
    expect(v2.data.proposal.status).toBe("approved");
    expect(v2.data.versions).toHaveLength(1);
    const pub = await call("POST", `/tournaments/${S.tid}/publish`, { confirm: true }, S.admin);
    expect(pub.status).toBe(200);
    expect(pub.data.tournament.status).toBe("published");
    expect((await call("PATCH", `/tournaments/${S.tid}`, { committee: { members: [], quorum: 1, threshold: "majority", chairCastingVote: false, allowAbstain: true, recuseInvolved: true } }, S.admin)).status).toBe(409);
  });

  it("public pages exclude private contact details", async () => {
    const pub = await call("GET", `/public/tournaments/${S.tid}`);
    expect(pub.status).toBe(200);
    const text = JSON.stringify(pub.data);
    expect(text).not.toContain("private@example.com");
    expect(text).not.toContain("9999999999");
    expect(pub.data.teams).toHaveLength(2);
    expect((await call("GET", "/public/home")).data.tournaments).toHaveLength(1);
  });

  it("scores a whole match with authorization, idempotency and stale-write protection", async () => {
    const [A, B] = [S.teams[0], S.teams[1]];
    const xi = { [A.id]: A.players.slice(0, 3).map((p: any) => p.id), [B.id]: B.players.slice(0, 3).map((p: any) => p.id) };
    expect((await call("PUT", `/matches/${S.mid}/setup`, { toss: { winnerTeamId: A.id, decision: "bat" }, xi }, S.cap)).status).toBe(403);
    expect((await call("PUT", `/matches/${S.mid}/setup`, { toss: { winnerTeamId: A.id, decision: "bat" }, xi }, S.sk)).status).toBe(200);
    const bogus = await call("PUT", `/matches/${S.mid}/setup`, { toss: { winnerTeamId: A.id, decision: "bat" }, xi: { ...xi, [A.id]: [...xi[A.id].slice(0, 2), "nobody"] } }, S.sk);
    expect(bogus.status).toBe(400);
    expect(bogus.data.code).toBe("NOT_IN_ROSTER");

    let version = 0;
    const send = async (event: any, cookie = S.sk, k = key(), v = version) => {
      const r = await call("POST", `/matches/${S.mid}/events`, { expectedVersion: v, idempotencyKey: k, event }, cookie);
      if (r.status === 200) version = r.data.version;
      return r;
    };
    const ball = (p: any = {}) => ({ eventType: "delivery", delivery: { batterRuns: 0, boundary: false, extra: null, extraRuns: 0, ...p } });
    const [a1, a2] = xi[A.id];
    const [b1, b2] = xi[B.id];

    expect((await send({ eventType: "innings_start", strikerId: a1, nonStrikerId: xi[A.id][1], bowlerId: b1 }, S.cap)).status).toBe(403);
    expect((await send({ eventType: "innings_start", strikerId: a1, nonStrikerId: a2, bowlerId: b1 })).status).toBe(200);

    const k = key();
    const first = await send(ball({ batterRuns: 4, boundary: true }), S.sk, k);
    expect(first.data.view.score.runs).toBe(4);
    const retry = await call("POST", `/matches/${S.mid}/events`, { expectedVersion: version - 1, idempotencyKey: k, event: ball({ batterRuns: 4, boundary: true }) }, S.sk);
    expect(retry.data.duplicate).toBe(true);
    expect(retry.data.view.score.runs).toBe(4); // not double-counted

    const stale = await call("POST", `/matches/${S.mid}/events`, { expectedVersion: 0, idempotencyKey: key(), event: ball() }, S.sk);
    expect(stale.status).toBe(409);
    expect(stale.data.code).toBe("STALE_VERSION");
    expect(stale.data.currentVersion).toBe(version);

    const illegal = await send(ball({ batterRuns: 3, boundary: true }));
    expect(illegal.status).toBe(422);

    const six = await send(ball({ batterRuns: 6, boundary: true }));
    expect(six.data.view.score.runs).toBe(10);
    // undo the last ball (scorekeeper may), then redo
    const lastEvent = (await call("GET", `/matches/${S.mid}/events`, undefined, S.sk)).data.events.at(-1);
    const undo = await call("POST", `/matches/${S.mid}/events/${lastEvent.eventId}/undo`, { expectedVersion: version, idempotencyKey: key(), reason: "wrong button" }, S.sk);
    expect(undo.status).toBe(200);
    version = undo.data.version;
    expect(undo.data.view.score.runs).toBe(4);
    for (let i = 0; i < 4; i++) await send(ball({ batterRuns: 1 }));
    const w = await send(ball({ wicket: { type: "bowled", dismissedBatterId: undefined } }));
    expect(w.status).toBe(400);
    const end = await send(ball({ batterRuns: 1 }));
    expect(end.data.view.score.overs).toBe("1.0");
    expect(end.data.progress.phase).toBe("innings_break");

    // second innings: chase
    expect((await send({ eventType: "innings_start", strikerId: b1, nonStrikerId: b2, bowlerId: a1 })).status).toBe(200);
    // Crash recovery: an event object was written but the function died before the snapshot was updated.
    const { writeJson } = await import("../server/storage");
    const { eventPath } = await import("../server/repo");
    await writeJson(eventPath(S.mid, version + 1), { eventType: "delivery", delivery: { batterRuns: 0, boundary: false, extra: null, extraRuns: 0 }, eventId: "orphan-1", matchId: S.mid, sequence: version + 1, createdAt: new Date().toISOString(), createdBy: "x", idempotencyKey: "orphan-key-1" }, { createOnly: true });
    const healed = await send(ball());
    expect(healed.status).toBe(409); // this device must refresh: the log moved on
    expect(healed.data.currentVersion).toBe(version + 1);
    version = healed.data.currentVersion;
    expect((await call("GET", `/matches/${S.mid}/live`)).data.view.score.legalBalls).toBe(1); // the orphan ball is now part of the score
    expect((await send(ball({ batterRuns: 6, boundary: true }))).data.view.target).toBe(10);
    const done = await send(ball({ batterRuns: 6, boundary: true }));
    expect(done.data.progress.phase).toBe("ready_to_complete");
    expect(done.data.progress.proposed.winnerTeamId).toBe(B.id);

    const notYet = await call("POST", `/matches/${S.mid}/complete`, { fieldingConfirmed: true, confirm: true }, S.cap);
    expect(notYet.status).toBe(403);
    const comp = await call("POST", `/matches/${S.mid}/complete`, { fieldingConfirmed: true, confirm: true }, S.sk);
    expect(comp.status).toBe(200);
    expect(comp.data.status).toBe("completed");
    expect((await send(ball())).status).toBe(409); // no events after completion
    S.bId = B.id;
    S.aId = A.id;
  });

  it("derives standings, awards and placements from the official record", async () => {
    const pub = await call("GET", `/public/tournaments/${S.tid}`);
    const d = pub.data.derived;
    expect(d.standings.rows[0].teamId).toBe(S.bId);
    expect(d.standings.rows[0].points).toBe(2);
    expect(d.standings.rows[0].explanation.length).toBeGreaterThan(0);
    expect(d.stats.boards.find((b: any) => b.key === "best_batter").winners.length).toBeGreaterThan(0);
    expect(d.stats.potm[0].winners.length).toBeGreaterThan(0);
    expect(d.placements.champions).toEqual([S.bId]);
    const sc = await call("GET", `/matches/${S.mid}/scorecard`);
    expect(sc.data.official.summary).toMatch(/won by/);
    expect(sc.data.innings).toHaveLength(2);
    const live = await call("GET", `/matches/${S.mid}/live`);
    expect(live.data.status).toBe("completed");
  });

  it("only rule-permitted committee outcomes are accepted, and decisions need votes", async () => {
    const bogus = await call("POST", `/matches/${S.mid}/decisions`, { caseType: "forfeit", outcomeId: "make_me_winner", teamId: S.aId, notes: "please" }, S.admin);
    expect(bogus.status).toBe(422);
    expect(bogus.data.code).toBe("OUTCOME_NOT_PERMITTED");
    const c = await call("POST", `/matches/${S.mid}/decisions`, { caseType: "protest", outcomeId: "protest_upheld_no_result", notes: "Wrong team batted" }, S.cap);
    expect(c.status).toBe(200);
    const cid = c.data.case.id;
    expect((await call("GET", `/public/tournaments/${S.tid}`)).data.derived.provisional).toBe(true);
    const v1 = await call("POST", `/matches/${S.mid}/decisions/${cid}/votes`, { vote: "approve" }, S.c1);
    expect(v1.data.case.status).toBe("pending");
    const v2 = await call("POST", `/matches/${S.mid}/decisions/${cid}/votes`, { vote: "approve", note: "agreed" }, S.c2);
    expect(v2.data.case.status).toBe("approved");
    const sc = await call("GET", `/matches/${S.mid}/scorecard`);
    expect(sc.data.official.type).toBe("no_result");
    expect(sc.data.official.source).toBe("committee");
    expect(sc.data.calculated.winnerTeamId).toBe(S.bId); // original calculated result is kept alongside
    expect(JSON.stringify(sc.data)).not.toContain("agreed"); // private vote notes stay private
    const st = (await call("GET", `/public/tournaments/${S.tid}`)).data.derived.standings;
    expect(st.rows.every((r: any) => r.points === 1 && r.noResult === 1)).toBe(true);
  });

  it("completes, archives, exports, deletes softly and restores", async () => {
    expect((await call("POST", `/tournaments/${S.tid}/complete`, { confirm: true }, S.admin)).status).toBe(200);
    expect((await call("POST", `/tournaments/${S.tid}/archive`, { confirm: true }, S.admin)).status).toBe(200);
    expect((await call("PUT", `/tournaments/${S.tid}/teams`, { teams: [] }, S.admin)).status).toBe(409);
    const ex = await call("GET", `/tournaments/${S.tid}/export?format=json`, undefined, S.admin);
    expect(ex.status).toBe(200);
    expect(ex.data.matches[0].events.length).toBeGreaterThan(5);
    expect((await call("GET", `/tournaments/${S.tid}/export?format=csv&dataset=standings`, undefined, S.admin)).data).toContain("Why this rank");
    expect((await call("GET", `/tournaments/${S.tid}/export?format=json`, undefined, S.c1)).status).toBe(403);
    expect((await call("DELETE", `/tournaments/${S.tid}`, { confirmName: "wrong" }, S.admin)).status).toBe(400);
    expect((await call("DELETE", `/tournaments/${S.tid}`, { confirmName: "Test Cup" }, S.admin)).status).toBe(200);
    expect((await call("GET", `/public/tournaments/${S.tid}`)).status).toBe(404);
    const restored = await call("POST", `/tournaments/${S.tid}/restore`, {}, S.admin);
    expect(restored.data.tournament.status).toBe("archived");
    expect((await call("GET", `/public/tournaments/${S.tid}`)).status).toBe(200);
    expect((await call("GET", "/cron/retention", undefined, undefined, {})).status).toBe(403);
    expect((await call("GET", "/cron/retention", undefined, undefined, { authorization: "Bearer cron-secret" })).status).toBe(200);
    const audit = await call("GET", `/tournaments/${S.tid}/audit`, undefined, S.admin);
    expect(audit.data.entries.some((e: any) => e.action === "score.undo")).toBe(true);
  });
});
