import { getSessionUser } from "./auth";
import { ApiError, assertSameOrigin, errorResponse, json, type Route } from "./http";
import { authRoutes } from "./routesAuth";
import { lifecycleRoutes } from "./lifecycle";
import { matchRoutes } from "./routesMatch";
import { publicRoutes } from "./routesPublic";
import { selftestRoutes } from "./selftest";
import { tournamentRoutes } from "./routesTournament";
import { storageMode } from "./storage";

const routes: Route[] = [...authRoutes, ...publicRoutes, ...tournamentRoutes, ...lifecycleRoutes, ...matchRoutes, ...selftestRoutes];

/** Single entry point for every /api/* request (one Vercel Function, framework-agnostic). */
export async function handle(req: Request): Promise<Response> {
  try {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/api/, "").replace(/\/+$/, "") || "/";
    if (path === "/health") {
      // Configuration check only (booleans, never values) so a bad deployment is diagnosable from the browser.
      const sessionSecret = (process.env.SESSION_SECRET || "").length >= 32;
      const adminBootstrap = !!(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD);
      try {
        const storage = storageMode();
        return json({ ok: sessionSecret, storage, sessionSecret, adminBootstrap, ...(sessionSecret ? {} : { problem: "SESSION_SECRET is missing or shorter than 32 characters." }) }, sessionSecret ? 200 : 503);
      } catch (e) {
        return json({ ok: false, problem: e instanceof Error ? e.message : "Storage is not configured.", sessionSecret, adminBootstrap }, 503);
      }
    }
    const method = req.method.toUpperCase();
    const methodOk = routes.filter((r) => r.method === method);
    for (const r of methodOk) {
      const m = r.re.exec(path);
      if (!m) continue;
      const params: Record<string, string> = {};
      r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
      const isCron = path.startsWith("/cron/");
      if (method !== "GET" && method !== "HEAD" && !isCron) assertSameOrigin(req);
      const user = await getSessionUser(req);
      const out = await r.handler({ req, url, params, user });
      return out instanceof Response ? out : json(out);
    }
    const otherMethod = routes.some((r) => r.method !== method && r.re.test(path));
    if (otherMethod) throw new ApiError(405, "METHOD_NOT_ALLOWED", "That method is not supported here.");
    throw new ApiError(404, "NOT_FOUND", "That API route does not exist.");
  } catch (e) {
    return errorResponse(e);
  }
}
