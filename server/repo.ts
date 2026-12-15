import type { Ruleset } from "../src/lib/engine/rules";
import type { MatchContext } from "../src/lib/engine/types";
import type { AuditEntry, DecisionCase, DerivedDoc, FixturesDoc, IndexEntry, MatchDoc, RulebookVersion, Snapshot, TeamsDoc, Tournament } from "../src/lib/domain";
import type { SessionUser } from "./auth";
import { notFound, rid } from "./http";
import { readJson, updateJson, writeJson, type Stored } from "./storage";

export const INDEX = "index/tournaments.json";
export const tp = (tid: string, rest: string) => `tournaments/${tid}/${rest}`;
export const matchPath = (mid: string, rest: string) => {
  const { tid } = parseMatchId(mid);
  return tp(tid, `matches/${mid}/${rest}`);
};
export const eventPath = (mid: string, seq: number) => matchPath(mid, `events/${String(seq).padStart(6, "0")}.json`);

/** Match ids are `${tournamentId}_${fixtureId}` so a match can be located without a lookup table. */
export const makeMatchId = (tid: string, fid: string) => `${tid}_${fid}`;
export function parseMatchId(mid: string): { tid: string; fid: string } {
  const [tid, fid] = mid.split("_");
  if (!tid || !fid || mid.split("_").length !== 2) throw notFound("That match");
  return { tid, fid };
}

const now = () => new Date().toISOString();

/* ---------------- tournaments ---------------- */
export async function readTournament(tid: string): Promise<Stored<Tournament>> {
  const r = await readJson<Tournament>(tp(tid, "tournament.json"));
  if (!r || r.data.status === "deleted") throw notFound("That tournament");
  return r;
}
export async function readTournamentAny(tid: string): Promise<Stored<Tournament> | null> {
  return readJson<Tournament>(tp(tid, "tournament.json"));
}
export const getTournament = async (tid: string) => (await readTournament(tid)).data;

export async function updateTournament(tid: string, mutate: (t: Tournament) => void | Tournament | Promise<void | Tournament>): Promise<Tournament> {
  const out = await updateJson<Tournament>(tp(tid, "tournament.json"), async (t) => {
    const r = (await mutate(t)) ?? t;
    r.updatedAt = now();
    return r;
  });
  await syncIndex(out);
  return out;
}

export async function readIndex(): Promise<IndexEntry[]> {
  return (await readJson<{ tournaments: IndexEntry[] }>(INDEX))?.data.tournaments ?? [];
}
export async function syncIndex(t: Tournament, champions?: string[]): Promise<void> {
  const entry: IndexEntry = {
    id: t.id,
    slug: t.slug,
    name: t.name,
    season: t.season,
    status: t.status,
    visibility: t.visibility,
    startDate: t.startDate,
    endDate: t.endDate,
    location: t.location,
    organizerId: t.organizerId,
    updatedAt: t.updatedAt,
  };
  await updateJson<{ version: number; tournaments: IndexEntry[] }>(
    INDEX,
    (doc) => {
      const i = doc.tournaments.findIndex((x) => x.id === t.id);
      const prev = i >= 0 ? doc.tournaments[i] : undefined;
      const e = { ...entry, champions: champions ?? prev?.champions };
      if (i >= 0) doc.tournaments[i] = e;
      else doc.tournaments.push(e);
    },
    { init: () => ({ version: 0, tournaments: [] }) },
  );
}

/** Latest approved rulebook version whose effective time has passed. */
export function activeRulebook(t: Tournament, at = new Date()): RulebookVersion | null {
  const ok = t.rulebook.versions.filter((v) => Date.parse(v.effectiveFrom) <= at.getTime());
  return ok.length ? ok.reduce((a, b) => (b.version > a.version ? b : a)) : null;
}

/* ---------------- teams, fixtures ---------------- */
export async function readTeams(tid: string): Promise<Stored<TeamsDoc>> {
  return (await readJson<TeamsDoc>(tp(tid, "teams.json"))) ?? { data: { schemaVersion: 1, version: 0, teams: [] }, etag: null };
}
export async function readFixtures(tid: string): Promise<Stored<FixturesDoc>> {
  return (await readJson<FixturesDoc>(tp(tid, "fixtures.json"))) ?? { data: { schemaVersion: 1, version: 0, fixtures: [] }, etag: null };
}
export const updateFixtures = (tid: string, mutate: (d: FixturesDoc) => void | FixturesDoc | Promise<void | FixturesDoc>) =>
  updateJson<FixturesDoc>(tp(tid, "fixtures.json"), mutate, { init: () => ({ schemaVersion: 1, version: 0, fixtures: [] }) });
export const updateTeams = (tid: string, mutate: (d: TeamsDoc) => void | TeamsDoc | Promise<void | TeamsDoc>) =>
  updateJson<TeamsDoc>(tp(tid, "teams.json"), mutate, { init: () => ({ schemaVersion: 1, version: 0, teams: [] }) });

/* ---------------- matches ---------------- */
export async function readMatch(mid: string): Promise<Stored<MatchDoc>> {
  const r = await readJson<MatchDoc>(matchPath(mid, "match.json"));
  if (!r) throw notFound("That match");
  return r;
}
export const updateMatch = (mid: string, mutate: (m: MatchDoc) => void | MatchDoc | Promise<void | MatchDoc>) => updateJson<MatchDoc>(matchPath(mid, "match.json"), mutate);
export async function readSnapshot(mid: string): Promise<Stored<Snapshot> | null> {
  return readJson<Snapshot>(matchPath(mid, "snapshot.json"));
}
export const writeSnapshot = (mid: string, snap: Snapshot, ifMatch: string | null) => writeJson(matchPath(mid, "snapshot.json"), snap, ifMatch ? { ifMatch } : { createOnly: true });

/* ---------------- cases ---------------- */
export const casePath = (tid: string, cid: string) => tp(tid, `cases/${cid}.json`);
export async function readCase(tid: string, cid: string): Promise<Stored<DecisionCase>> {
  const r = await readJson<DecisionCase>(casePath(tid, cid));
  if (!r) throw notFound("That case");
  return r;
}

/* ---------------- derived ---------------- */
export const readDerived = async (tid: string) => (await readJson<DerivedDoc>(tp(tid, "standings.json")))?.data ?? null;

/* ---------------- audit ---------------- */
export async function audit(tid: string, actor: Pick<SessionUser, "id" | "name"> | { id: string; name: string }, action: string, target: string, reason?: string, detail?: Record<string, unknown>) {
  const entry: AuditEntry = { id: rid(12), at: now(), actorId: actor.id, actorName: actor.name, action, target, reason, detail };
  const day = entry.at.slice(0, 10);
  await updateJson<{ version: number; entries: AuditEntry[] }>(
    tp(tid, `audit/${day}.json`),
    (d) => {
      d.entries.push(entry);
    },
    { init: () => ({ version: 0, entries: [] }) },
  );
}

/* ---------------- engine context ---------------- */
export function buildCtx(m: MatchDoc, rules: Ruleset, teamNames: Record<string, string>): MatchContext {
  return {
    matchId: m.id,
    teamAId: m.teamAId,
    teamBId: m.teamBId,
    scheduledOvers: m.overs,
    toss: m.toss,
    xi: m.xi,
    rules,
    teamNames,
  };
}

export const nowIso = now;
