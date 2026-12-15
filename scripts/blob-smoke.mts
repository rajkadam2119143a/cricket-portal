/**
 * Run this ONCE against your real private Blob store before going live:
 *
 *   set BLOB_READ_WRITE_TOKEN=...   (or `vercel env pull .env.local` then `npx tsx --env-file=.env.local scripts/blob-smoke.mts`)
 *   npx tsx scripts/blob-smoke.mts
 *
 * It uses a throw-away prefix and checks the exact behaviours the portal relies on:
 * private read-after-write, create-only writes, ETag-conditional writes, listing and deletion.
 */
if (!process.env.BLOB_READ_WRITE_TOKEN) {
  console.error("BLOB_READ_WRITE_TOKEN is not set - nothing to test.");
  process.exit(1);
}
process.env.PORTAL_PREFIX = `smoke-${Date.now()}`;
const { ConflictError, readJson, writeJson, listKeys, deleteKeys, updateJson, storageMode } = await import("../server/storage");

let failures = 0;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) failures++;
};
const throwsConflict = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return false;
  } catch (e) {
    return e instanceof ConflictError;
  }
};

console.log(`Storage mode: ${storageMode()}  prefix: ${process.env.PORTAL_PREFIX}`);
const p = "smoke/doc.json";
const w1 = await writeJson(p, { n: 1 }, { createOnly: true });
check("create-only write succeeds", !!w1);
check("create-only write refuses to overwrite", await throwsConflict(() => writeJson(p, { n: 2 }, { createOnly: true })));
const r1 = await readJson<{ n: number }>(p);
check("read returns what was written (private, uncached)", r1?.data.n === 1 && !!r1.etag);
await writeJson(p, { n: 2 }, { ifMatch: r1!.etag });
check("conditional write with the current ETag succeeds", (await readJson<{ n: number }>(p))?.data.n === 2);
check("conditional write with a stale ETag is rejected", await throwsConflict(() => writeJson(p, { n: 3 }, { ifMatch: r1!.etag })));
check("missing document reads as null", (await readJson("smoke/nope.json")) === null);
const results = await Promise.all(Array.from({ length: 5 }, (_, i) => updateJson<{ version: number; hits: number[] }>("smoke/counter.json", (d) => void d.hits.push(i), { init: () => ({ version: 0, hits: [] }) })));
const final = await readJson<{ hits: number[] }>("smoke/counter.json");
check("5 concurrent read-modify-writes all land (none lost)", final?.data.hits.length === 5 && results.length === 5);
await writeJson("smoke/events/000002.json", { s: 2 }, { createOnly: true });
await writeJson("smoke/events/000001.json", { s: 1 }, { createOnly: true });
const keys = (await listKeys("smoke/events/")).sort();
check("list by prefix returns both events", keys.length === 2 && keys[0].endsWith("000001.json"));
await deleteKeys(await listKeys("smoke/"));
check("delete removes the objects", (await listKeys("smoke/")).length === 0);
console.log(failures ? `\n${failures} check(s) FAILED - do not go live until these pass.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
