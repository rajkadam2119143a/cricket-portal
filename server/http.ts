import { z } from "zod";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}
export const bad = (code: string, message: string, extra?: Record<string, unknown>) => new ApiError(400, code, message, extra);
export const forbidden = (message = "You do not have permission to do that.") => new ApiError(403, "FORBIDDEN", message);
export const notFound = (what = "That item") => new ApiError(404, "NOT_FOUND", `${what} was not found.`);
export const conflict = (code: string, message: string, extra?: Record<string, unknown>) => new ApiError(409, code, message, extra);

export const NO_STORE = { "Cache-Control": "no-store" };

export function json(data: unknown, status = 200, headers: Record<string, string> = NO_STORE): Response {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers } });
}

export function errorResponse(e: unknown): Response {
  if (e instanceof ApiError) return json({ code: e.code, message: e.message, ...e.extra }, e.status);
  if (e instanceof z.ZodError) {
    const issues = e.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    const first = issues[0];
    return json({ code: "VALIDATION", message: first ? `${first.path ? first.path + ": " : ""}${first.message}` : "Invalid input.", issues }, 400);
  }
  console.error("Unhandled API error", e);
  // Opt-in diagnostics: set PORTAL_DEBUG=1 in the environment to see the real cause in the error box.
  // Leave it unset normally - internal messages should not be shown to visitors.
  const detail = process.env.PORTAL_DEBUG === "1" && e instanceof Error ? ` [debug: ${e.name}: ${e.message.split("\n")[0].slice(0, 240)}]` : "";
  return json({ code: "SERVER_ERROR", message: "Something went wrong on the server. Please try again." + detail }, 500);
}

export async function readBody<T>(req: Request, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw bad("BAD_JSON", "The request body was not valid JSON.");
  }
  return schema.parse(raw);
}

/* ---- tiny best-effort rate limiter (per function instance; pair with Vercel Firewall rules) ---- */
const buckets = new Map<string, { n: number; reset: number }>();
export function rateLimit(k: string, max: number, windowMs: number): void {
  const now = Date.now();
  const b = buckets.get(k);
  if (!b || b.reset < now) {
    buckets.set(k, { n: 1, reset: now + windowMs });
    if (buckets.size > 5000) for (const [kk, v] of buckets) if (v.reset < now) buckets.delete(kk);
    return;
  }
  b.n += 1;
  if (b.n > max) throw new ApiError(429, "RATE_LIMITED", "Too many requests. Please wait a moment and try again.", { retryAfterSeconds: Math.ceil((b.reset - now) / 1000) });
}

export const clientIp = (req: Request) => (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";

/** CSRF defence for cookie auth: JSON content-type + same-origin Origin header on every state change. */
export function assertSameOrigin(req: Request): void {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host) throw new ApiError(403, "CSRF", "Missing origin header.");
  let oh = "";
  try {
    oh = new URL(origin).host;
  } catch {
    throw new ApiError(403, "CSRF", "Bad origin header.");
  }
  if (oh !== host) throw new ApiError(403, "CSRF", "Cross-site request blocked.");
  if (!(req.headers.get("content-type") ?? "").includes("application/json") && req.headers.get("content-length") !== "0")
    throw new ApiError(415, "CONTENT_TYPE", "Requests must be JSON.");
}

/* ---- sanitizers for user-entered text ---- */
export const clean = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/[<>]/g, "").trim();
export const zText = (max: number) => z.string().transform(clean).pipe(z.string().max(max));
export const zName = (max = 80) => z.string().transform(clean).pipe(z.string().min(1, "Required").max(max));
export const zId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id");
export const zIso = z.string().refine((s) => !Number.isNaN(Date.parse(s)), "Invalid date");
export const zUrl = z
  .string()
  .max(500)
  .refine((s) => s === "" || /^https:\/\//.test(s), "Must be an https:// link")
  .optional();

export const rid = (n = 10) => crypto.randomUUID().replaceAll("-", "").slice(0, n);

export type Ctx = {
  req: Request;
  url: URL;
  params: Record<string, string>;
  user: import("./auth").SessionUser | null;
};
export type Handler = (c: Ctx) => Promise<unknown>;
export interface Route {
  method: string;
  re: RegExp;
  keys: string[];
  handler: Handler;
  public: boolean;
}
export function route(method: string, pattern: string, handler: Handler, opts: { public?: boolean } = {}): Route {
  const keys: string[] = [];
  const re = new RegExp("^" + pattern.replace(/:([A-Za-z]+)/g, (_, k) => (keys.push(k), "([^/]+)")) + "/?$");
  return { method, re, keys, handler, public: !!opts.public };
}
