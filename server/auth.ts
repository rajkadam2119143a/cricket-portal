import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { jwtVerify, SignJWT } from "jose";
import type { PublicUser, Role } from "../src/lib/domain";
import { ROLES } from "../src/lib/domain";
import { ApiError, bad, rid } from "./http";
import { readJson, updateJson } from "./storage";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export interface UserRecord extends PublicUser {
  passwordHash: string;
  createdAt: string;
  mustChangePassword?: boolean;
}
interface UsersDoc {
  schemaVersion: 1;
  version: number;
  users: UserRecord[];
}
const USERS = "auth/users.json";
export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export const COOKIE = "portal_session";
const SESSION_SECONDS = 60 * 60 * 24 * 7;

function secret(): Uint8Array {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) {
    if (process.env.VERCEL || process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET must be set (32+ characters).");
    return new TextEncoder().encode("dev-only-secret-dev-only-secret-dev-only!");
  }
  return new TextEncoder().encode(s);
}

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const h = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString("hex")}$${h.toString("hex")}`;
}
export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, saltHex, hashHex] = stored.split("$");
  if (alg !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const got = await scrypt(pw, Buffer.from(saltHex, "hex"), expected.length);
  return got.length === expected.length && timingSafeEqual(got, expected);
}

let cache: { at: number; users: UserRecord[] } | null = null;
export async function loadUsers(force = false): Promise<UserRecord[]> {
  if (!force && cache && Date.now() - cache.at < 15_000) return cache.users;
  const doc = await readJson<UsersDoc>(USERS);
  cache = { at: Date.now(), users: doc?.data.users ?? [] };
  return cache.users;
}

export const toPublicUser = (u: UserRecord): PublicUser => ({ id: u.id, email: u.email, name: u.name, role: u.role, disabled: u.disabled });

export function checkPasswordStrength(pw: string) {
  if (pw.length < 10) throw bad("WEAK_PASSWORD", "Use a password of at least 10 characters.");
}

export async function createUser(input: { email: string; name: string; role: Role; password: string }): Promise<UserRecord> {
  checkPasswordStrength(input.password);
  if (!ROLES.includes(input.role)) throw bad("BAD_ROLE", "Unknown role.");
  const email = input.email.trim().toLowerCase();
  const passwordHash = await hashPassword(input.password);
  let created!: UserRecord;
  await updateJson<UsersDoc>(
    USERS,
    (doc) => {
      if (doc.users.some((u) => u.email === email)) throw bad("EMAIL_TAKEN", "A user with that email already exists.");
      created = { id: rid(12), email, name: input.name, role: input.role, passwordHash, createdAt: new Date().toISOString() };
      doc.users.push(created);
    },
    { init: () => ({ schemaVersion: 1, version: 0, users: [] }) },
  );
  cache = null;
  return created;
}

export async function updateUser(id: string, patch: { name?: string; role?: Role; disabled?: boolean; password?: string }): Promise<UserRecord> {
  const hash = patch.password ? (checkPasswordStrength(patch.password), await hashPassword(patch.password)) : null;
  let out!: UserRecord;
  await updateJson<UsersDoc>(USERS, (doc) => {
    const u = doc.users.find((x) => x.id === id);
    if (!u) throw new ApiError(404, "NOT_FOUND", "User not found.");
    if (patch.name !== undefined) u.name = patch.name;
    if (patch.role !== undefined) u.role = patch.role;
    if (patch.disabled !== undefined) u.disabled = patch.disabled;
    if (hash) u.passwordHash = hash;
    out = u;
  });
  cache = null;
  return out;
}

/** First run only: while there are no users, the env admin credentials create the first administrator. */
async function ensureBootstrapAdmin(email: string, password: string): Promise<void> {
  const users = await loadUsers(true);
  if (users.length) return;
  const ae = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const ap = process.env.ADMIN_PASSWORD;
  if (!ae || !ap || ae !== email || ap !== password) return;
  await createUser({ email: ae, name: process.env.ADMIN_NAME?.trim() || "Administrator", role: "admin", password: ap });
}

export async function login(email: string, password: string): Promise<{ token: string; user: PublicUser }> {
  const e = email.trim().toLowerCase();
  await ensureBootstrapAdmin(e, password);
  const users = await loadUsers(true);
  const u = users.find((x) => x.email === e);
  // Always run a hash comparison so timing does not reveal whether the email exists.
  const ok = await verifyPassword(password, u?.passwordHash ?? "scrypt$00$00");
  if (!u || !ok || u.disabled) throw new ApiError(401, "BAD_LOGIN", "That email and password do not match an active account.");
  const token = await new SignJWT({ name: u.name, role: u.role, email: u.email })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(u.id)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_SECONDS}s`)
    .sign(secret());
  return { token, user: toPublicUser(u) };
}

export function sessionCookie(token: string | null, req: Request): string {
  const secure = new URL(req.url).protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
  const base = `${COOKIE}=${token ?? ""}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? SESSION_SECONDS : 0}`;
  return secure ? `${base}; Secure` : base;
}

function readCookie(req: Request, name: string): string | null {
  const raw = req.headers.get("cookie");
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

/** Verifies the cookie AND that the account still exists and is enabled (cached 15s). */
export async function getSessionUser(req: Request): Promise<SessionUser | null> {
  const token = readCookie(req, COOKIE);
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    const id = String(payload.sub);
    const users = await loadUsers();
    const u = users.find((x) => x.id === id);
    if (!u || u.disabled) return null;
    return { id: u.id, email: u.email, name: u.name, role: u.role };
  } catch {
    return null;
  }
}
