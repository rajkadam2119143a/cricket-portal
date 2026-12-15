// Local check of the BUNDLED Vercel entry (api/index.js): emulates the /api/:path* -> /api/index?__p= rewrite and calls the (req,res) handler.
import http from "node:http";
import { createRequire } from "node:module";
const handler: (req: http.IncomingMessage, res: http.ServerResponse) => void = createRequire(import.meta.url)("../api/index.js");

process.env.PORTAL_LOCAL_STORAGE = "1";
process.env.ADMIN_EMAIL ||= "admin@example.com";
process.env.ADMIN_PASSWORD ||= "admin-password-123";
process.env.SESSION_SECRET ||= "local-check-secret-local-check-secret-1234";

const server = http.createServer((req, res) => {
  const u = new URL(req.url!, "http://x");
  if (u.pathname.startsWith("/api/")) {
    const p = u.pathname.slice(5);
    u.searchParams.set("__p", p);
    req.url = "/api/index?" + u.searchParams.toString();
  }
  handler(req, res);
});
await new Promise<void>((r) => server.listen(0, r));
const base = `http://localhost:${(server.address() as any).port}`;
const show = async (label: string, init?: RequestInit, path = "") => {
  const r = await fetch(base + path, init);
  console.log(label, r.status, (await r.text()).slice(0, 120));
  return r;
};
await show("health        ", undefined, "/api/health");
await show("public/home   ", undefined, "/api/public/home?x=1");
await show("unknown route ", undefined, "/api/nope/nothing");
const login = await show("login         ", { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ email: "admin@example.com", password: "admin-password-123" }) }, "/api/auth/login");
console.log("set-cookie    ", login.headers.get("set-cookie")?.slice(0, 40));
server.close();
