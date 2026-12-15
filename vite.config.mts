import react from "@vitejs/plugin-react";
import { loadEnv, type Plugin } from "vite";
import { defineConfig } from "vite";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { IncomingMessage, ServerResponse } from "node:http";

const root = path.dirname(fileURLToPath(import.meta.url));

/**
 * Dev only: serves /api/* by calling the very same handler that Vercel runs in production
 * (api/[...path].ts -> server/index.ts). Storage falls back to ./.data when no Blob token is set.
 */
function devApi(mode: string): Plugin {
  return {
    name: "portal-dev-api",
    configureServer(server) {
      const env = loadEnv(mode, root, "");
      for (const [k, v] of Object.entries(env)) if (process.env[k] === undefined) process.env[k] = v;
      process.env.ADMIN_EMAIL ??= "admin@example.com";
      process.env.ADMIN_PASSWORD ??= "admin-password-123";
      process.env.ADMIN_NAME ??= "Demo Administrator";
      if (!process.env.BLOB_READ_WRITE_TOKEN) {
        console.log("\n[portal] Dev storage: ./.data (local files). First-run admin: " + process.env.ADMIN_EMAIL + " / " + process.env.ADMIN_PASSWORD + "\n");
      }
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        if (!req.url?.startsWith("/api")) return next();
        try {
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const body = Buffer.concat(chunks);
          const url = `http://${req.headers.host}${req.url}`;
          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
          const request = new Request(url, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method ?? "GET") || !body.length ? undefined : body });
          const mod = await server.ssrLoadModule("/server/index.ts");
          const response: Response = await (mod as { handle: (r: Request) => Promise<Response> }).handle(request);
          res.statusCode = response.status;
          response.headers.forEach((v, k) => {
            if (k.toLowerCase() !== "set-cookie") res.setHeader(k, v);
          });
          const cookies = response.headers.getSetCookie?.() ?? [];
          if (cookies.length) res.setHeader("Set-Cookie", cookies);
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (e) {
          console.error(e);
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ code: "SERVER_ERROR", message: "Dev API failed - see terminal." }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), devApi(mode)],
  resolve: { alias: { "@": path.resolve(root, "src") } },
  build: { outDir: "dist", sourcemap: false },
}));
