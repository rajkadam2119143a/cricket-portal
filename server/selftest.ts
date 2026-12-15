import { del, get, put } from "@vercel/blob";
import { json, route } from "./http";
import { requireRole } from "./perm";
import { ConflictError, deleteKeys, key, listKeys, readJson, storageMode, writeJson } from "./storage";

/**
 * Admin-only "is my storage wired up correctly?" report. Runs the exact operations the portal depends on
 * (create-only write, ETag read, conditional overwrite) against a throw-away key and reports each result.
 * Open /api/admin/storage-check while signed in as an administrator.
 */
type Step = { step: string; ok: boolean; detail?: string };

const msg = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message.split("\n")[0].slice(0, 220)}` : String(e));

export const selftestRoutes = [
  route("GET", "/admin/storage-check", async ({ user }) => {
    requireRole(user, "admin");
    const steps: Step[] = [];
    const run = async <T,>(step: string, fn: () => Promise<T>, detail?: (r: T) => string): Promise<T | undefined> => {
      try {
        const r = await fn();
        steps.push({ step, ok: true, detail: detail?.(r) });
        return r;
      } catch (e) {
        steps.push({ step, ok: false, detail: msg(e) });
        return undefined;
      }
    };
    const mode = storageMode();
    const doc = `_selftest/${Date.now()}.json`;
    const created = await run("create-only write of a new document", () => writeJson(doc, { n: 1, version: 1 }, { createOnly: true }), (r) => `etag from write: ${r.etag}`);
    await run("a second create-only write is refused (ConflictError expected)", async () => {
      try {
        await writeJson(doc, { n: 9 }, { createOnly: true });
      } catch (e) {
        if (e instanceof ConflictError) return "refused as expected";
        throw e;
      }
      throw new Error("It overwrote the document instead of refusing.");
    });
    const read = await run("read the document back", () => readJson<{ n: number }>(doc), (r) => (r ? `n=${r.data.n}, etag from read: ${r.etag}` : "NOT FOUND (read returned null)"));
    if (created && read) await run("write and read etags are identical", async () => { if (created.etag !== read.etag) throw new Error(`write etag ${created.etag} != read etag ${read.etag}`); return "same"; });
    if (read) {
      const second = await run("conditional overwrite using the etag from the read", () => writeJson(doc, { n: 2, version: 2 }, { ifMatch: read.etag }), (r) => `new etag: ${r.etag}`);
      if (second) await run("conditional overwrite using the etag returned by the previous write", () => writeJson(doc, { n: 3, version: 3 }, { ifMatch: second.etag }));
    }
    // Raw SDK probe, to show what the store itself reports about ETags.
    const raw = `${key("_selftest")}/raw-${Date.now()}.json`;
    await run("raw SDK: put then get a private blob", async () => {
      const p = await put(raw, "{}", { access: "private", contentType: "application/json", addRandomSuffix: false, allowOverwrite: true });
      const g = await get(raw, { access: "private", useCache: false });
      return { putEtag: p.etag, getEtag: g && g.statusCode === 200 ? g.blob.etag : null };
    }, (r) => `put etag ${r.putEtag} | get etag ${r.getEtag}`);
    await run("clean up the test documents", async () => {
      await deleteKeys(await listKeys("_selftest/"));
      await del(raw).catch(() => undefined);
    });
    const ok = steps.every((s) => s.ok);
    return json({ ok, storage: mode, steps });
  }),
];
