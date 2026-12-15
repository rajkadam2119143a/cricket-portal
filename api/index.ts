import type { IncomingMessage, ServerResponse } from "node:http";
import { handle } from "../server/index";

// One Vercel Function serves the whole API. vercel.json rewrites /api/* to this file and passes the
// original sub-path in the `__p` query parameter, so the route table in server/index.ts stays the
// single source of truth. Uses the classic Node (req, res) signature, which every Vercel runtime supports.
export const config = { maxDuration: 30 };

const NO_BODY = new Set(["GET", "HEAD"]);

async function readBody(req: IncomingMessage): Promise<Buffer | undefined> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(typeof c === "string" ? Buffer.from(c) : (c as Buffer));
  return chunks.length ? Buffer.concat(chunks) : undefined;
}

function toRequestUrl(req: IncomingMessage): URL {
  const proto = String(req.headers["x-forwarded-proto"] || "https").split(",")[0].trim();
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "localhost").split(",")[0].trim();
  const url = new URL(req.url || "/", `${proto}://${host}`);
  const p = url.searchParams.get("__p");
  if (p !== null) {
    url.searchParams.delete("__p");
    url.pathname = "/api/" + p.replace(/^\/+/, "");
  }
  return url;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const method = (req.method || "GET").toUpperCase();
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (v === undefined) continue;
      if (Array.isArray(v)) v.forEach((x) => headers.append(k, x));
      else headers.set(k, v);
    }
    const body = NO_BODY.has(method) ? undefined : await readBody(req);
    const request = new Request(toRequestUrl(req), { method, headers, body: body ? new Uint8Array(body) : undefined });
    const response = await handle(request);

    res.statusCode = response.status;
    const cookies = response.headers.getSetCookie?.() ?? [];
    response.headers.forEach((value, key) => {
      if (key.toLowerCase() === "set-cookie") return;
      res.setHeader(key, value);
    });
    if (cookies.length) res.setHeader("set-cookie", cookies);
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (e) {
    console.error("api handler failed", e);
    res.statusCode = 500;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ code: "SERVER_ERROR", message: "Something went wrong on the server. Please try again." }));
  }
}
