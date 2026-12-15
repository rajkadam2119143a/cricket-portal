/**
 * LOCAL DEVELOPMENT ONLY. Creates a demo tournament in ./.data (the local-file storage adapter) so you can
 * click through the app. It refuses to run against a real Blob store - production data is never seeded.
 *
 *   npm run seed
 *   npm run dev      -> sign in as admin@example.com / admin-password-123
 */
if (process.env.BLOB_READ_WRITE_TOKEN || process.env.VERCEL || process.env.NODE_ENV === "production") {
  console.error("Refusing to seed: this looks like a real environment. The seed is for local development only.");
  process.exit(1);
}
process.env.PORTAL_LOCAL_STORAGE = "1";
process.env.ADMIN_EMAIL ??= "admin@example.com";
process.env.ADMIN_PASSWORD ??= "admin-password-123";
process.env.ADMIN_NAME ??= "Demo Administrator";

const { handle } = await import("../server/index");

async function call(method: string, path: string, body?: unknown, cookie?: string) {
  const headers: Record<string, string> = { origin: "http://localhost:5173", "x-forwarded-host": "localhost:5173", "content-type": "application/json" };
  if (cookie) headers.cookie = cookie;
  const res = await handle(new Request(`http://localhost:5173/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${data?.message ?? "error"}`);
  return { data, cookie: res.headers.get("set-cookie")?.split(";")[0] };
}
let k = 0;
const key = () => `seed-${Date.now()}-${k++}-abcdefgh`;
const PW = "demo-password-123";

const admin = (await call("POST", "/auth/login", { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD })).cookie!;
const me = (await call("GET", "/auth/me", undefined, admin)).data.user;

async function user(email: string, name: string, role: string) {
  try {
    const u = (await call("POST", "/users", { email, name, role, password: PW }, admin)).data.user;
    return u.id as string;
  } catch {
    const list = (await call("GET", "/users", undefined, admin)).data.users as { id: string; email: string }[];
    return list.find((x) => x.email === email)!.id;
  }
}
const sk = await user("scorer@example.com", "Sam Scorer", "scorekeeper");
const c1 = await user("committee1@example.com", "Priya Committee", "committee");
const c2 = await user("committee2@example.com", "Arjun Committee", "committee");
const cap = await user("captain@example.com", "Cara Captain", "captain");

const t = (await call("POST", "/tournaments", { name: "Street Cup", season: "2026", description: "Demo six-over underarm tournament (seed data).", startDate: "2026-03-01", endDate: "2026-03-15", venues: ["Maidan Ground"], location: "Pune" }, admin)).data.tournament;
const tid = t.id as string;
await call("PATCH", `/tournaments/${tid}`, { committee: { members: [{ userId: me.id, name: me.name, role: "chair" }, { userId: c1, name: "Priya Committee", role: "voting" }, { userId: c2, name: "Arjun Committee", role: "voting" }], quorum: 2, threshold: "majority", chairCastingVote: true, allowAbstain: true, recuseInvolved: true } }, admin);
await call("PUT", `/tournaments/${tid}/rules/draft`, { ruleset: { oversPerInnings: 6, playingXI: 6, squadMax: 8, maxOversPerBowler: 2, tiePolicy: "super_over", superOverLimit: 1 } }, admin);

const names: [string, string][] = [["Lions", "LIO"], ["Tigers", "TIG"], ["Panthers", "PAN"], ["Hawks", "HAW"]];
const teams = names.map(([name, code], ti) => ({
  name,
  shortCode: code,
  captainUserId: ti === 0 ? cap : undefined,
  players: Array.from({ length: 7 }, (_, i) => ({ fullName: `${name} Player ${i + 1}`, displayName: `${code[0]}. Player ${i + 1}`, jersey: i + 1, rosterStatus: "active" as const })),
}));
const saved = (await call("PUT", `/tournaments/${tid}/teams`, { teams }, admin)).data.teams as { id: string; players: { id: string }[] }[];
const gen = (await call("POST", `/tournaments/${tid}/fixtures/generate`, { startAt: new Date(Date.now() + 3600_000).toISOString(), intervalMinutes: 90, venue: "Maidan Ground", matchesPerDay: 3 }, admin)).data.fixtures as { id: string; teamAId: string; teamBId: string }[];
for (const f of gen) await call("PATCH", `/tournaments/${tid}/fixtures/${f.id}`, { scorekeeperId: sk }, admin);

const prop = (await call("POST", `/tournaments/${tid}/rules/proposals`, { reason: "Initial rulebook" }, admin)).data.proposal;
const cookieOf = async (email: string) => (await call("POST", "/auth/login", { email, password: PW })).cookie!;
const [cc1, cc2, scorer] = [await cookieOf("committee1@example.com"), await cookieOf("committee2@example.com"), await cookieOf("scorer@example.com")];
await call("POST", `/tournaments/${tid}/rules/proposals/${prop.id}/votes`, { vote: "approve" }, cc1);
await call("POST", `/tournaments/${tid}/rules/proposals/${prop.id}/votes`, { vote: "approve" }, cc2);
await call("POST", `/tournaments/${tid}/publish`, { confirm: true }, admin);

// Play the first fixture to completion, set up the second so it is ready to score.
const xiOf = (teamId: string) => saved.find((x) => x.id === teamId)!.players.slice(0, 6).map((p) => p.id);
async function setup(f: { id: string; teamAId: string; teamBId: string }) {
  await call("PUT", `/matches/${tid}_${f.id}/setup`, { toss: { winnerTeamId: f.teamAId, decision: "bat" }, xi: { [f.teamAId]: xiOf(f.teamAId), [f.teamBId]: xiOf(f.teamBId) } }, scorer);
}
const first = gen[0];
await setup(first);
const mid = `${tid}_${first.id}`;
let version = 0;
const send = async (event: unknown) => {
  const r = await call("POST", `/matches/${mid}/events`, { expectedVersion: version, idempotencyKey: key(), event }, scorer);
  version = r.data.version;
  return r.data;
};
const ball = (p: Record<string, unknown> = {}) => ({ eventType: "delivery", delivery: { batterRuns: 0, boundary: false, extra: null, extraRuns: 0, ...p } });
const A = xiOf(first.teamAId);
const B = xiOf(first.teamBId);
const manage = async () => (await call("GET", `/matches/${mid}/manage`, undefined, scorer)).data;
/** Plays the current innings to its end, rotating three bowlers and taking a wicket on a few balls. */
async function playInnings(bowlers: string[], batters: string[], pattern: number[], wicketsAt: number[]) {
  let i = 0;
  let nextBatter = 2;
  for (let guard = 0; guard < 80; guard++) {
    const d = await manage();
    if (d.progress.phase !== "in_progress") return;
    const v = d.snapshot.view;
    const overIdx = Math.floor(v.score.legalBalls / 6);
    const attach = v.needsNewBowler ? { bowlerId: bowlers[overIdx % bowlers.length] } : {};
    if (wicketsAt.includes(i) && nextBatter < batters.length) {
      await send(ball({ ...attach, wicket: { type: "bowled", dismissedBatterId: v.striker.playerId, incomingBatterId: batters[nextBatter++] } }));
    } else {
      const r = pattern[i % pattern.length];
      await send(ball({ ...attach, batterRuns: r, boundary: r === 4 || r === 6 }));
    }
    i++;
  }
}
await send({ eventType: "innings_start", strikerId: A[0], nonStrikerId: A[1], bowlerId: B[0] });
await playInnings([B[0], B[1], B[2]], A, [1, 4, 0, 6, 1, 2, 0, 1], [9, 20]);
await send({ eventType: "innings_start", strikerId: B[0], nonStrikerId: B[1], bowlerId: A[0] });
await playInnings([A[0], A[1], A[2]], B, [4, 1, 6, 0, 2, 1, 1, 0], [12]);
const fin = await manage();
if (fin.progress.phase === "ready_to_complete") await call("POST", `/matches/${mid}/complete`, { fieldingConfirmed: true, confirm: true }, scorer);
if (gen[1]) await setup(gen[1]);

console.log(`\nSeeded "Street Cup" (${tid}).`);
console.log("Open the app (npm run dev) and sign in as:");
console.log(`  organizer/admin  ${process.env.ADMIN_EMAIL} / ${process.env.ADMIN_PASSWORD}`);
console.log(`  scorekeeper      scorer@example.com / ${PW}`);
console.log(`  committee        committee1@example.com, committee2@example.com / ${PW}`);
console.log(`  captain          captain@example.com / ${PW}`);
console.log(`Public page: /t/${t.slug}\n`);
