import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { del, get, list, put } from "@vercel/blob";

/**
 * Storage = JSON documents in a PRIVATE Vercel Blob store, reached only from server code.
 * Blob is object storage, not a database: no transactions, no joins. Safety comes from
 *   - conditional writes (ETag / ifMatch) on every read-modify-write document,
 *   - create-only writes (allowOverwrite:false) for immutable event objects,
 *   - one scorer per match and a version number checked on every score write.
 *
 * Local development (no BLOB_READ_WRITE_TOKEN, not on Vercel) falls back to ./.data so the app
 * runs offline. That adapter is refused in production.
 */

export class ConflictError extends Error {
  constructor(message = "The document was changed by someone else.") {
    super(message);
    this.name = "ConflictError";
  }
}

export interface Stored<T> {
  data: T;
  etag: string | null;
}

const PREFIX = (process.env.PORTAL_PREFIX || "portal").replace(/^\/+|\/+$/g, "");
export const key = (p: string) => `${PREFIX}/${p.replace(/^\/+/, "")}`;

const useLocal = () => {
  if (process.env.PORTAL_LOCAL_STORAGE === "1") return true;
  if (process.env.BLOB_READ_WRITE_TOKEN) return false;
  if (process.env.VERCEL || process.env.NODE_ENV === "production")
    throw new Error("BLOB_READ_WRITE_TOKEN is not set. Connect a private Vercel Blob store to this project (see README).");
  return true;
};

export const storageMode = () => (useLocal() ? "local-file (development only)" : "vercel-blob");

const LOCAL_ROOT = path.resolve(process.cwd(), ".data");
const localFile = (p: string) => {
  const full = path.resolve(LOCAL_ROOT, p);
  if (!full.startsWith(LOCAL_ROOT)) throw new Error("Bad path");
  return full;
};
const etagOf = (text: string) => createHash("sha1").update(text).digest("hex");
/** Local adapter only: serialise writes per file so the compare-then-write below behaves like a conditional write. */
const locks = new Map<string, Promise<unknown>>();
async function withLock<T>(file: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(file) ?? Promise.resolve();
  const run = prev.catch(() => undefined).then(fn);
  locks.set(file, run);
  try {
    return await run;
  } finally {
    if (locks.get(file) === run) locks.delete(file);
  }
}

/**
 * Blob serves reads through a CDN that may mark the ETag as weak (W/"abc"), but conditional writes (ifMatch)
 * only accept the strong form ("abc"). Strip the weak prefix so the value we read can be sent back unchanged.
 */
export const strongEtag = (e: string | null | undefined) => (e ? e.replace(/^W\//, "") : null);

export async function readJson<T>(p: string): Promise<Stored<T> | null> {
  const k = key(p);
  if (useLocal()) {
    try {
      const text = await fs.readFile(localFile(k), "utf8");
      return { data: JSON.parse(text) as T, etag: etagOf(text) };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  }
  const res = await get(k, { access: "private", useCache: false });
  if (!res || res.statusCode !== 200) return null;
  const text = await new Response(res.stream).text();
  return { data: JSON.parse(text) as T, etag: strongEtag(res.blob.etag) };
}

export interface WriteOpts {
  /** Only write if the stored ETag still matches (use the etag from readJson). */
  ifMatch?: string | null;
  /** Fail with ConflictError when the object already exists (immutable event objects). */
  createOnly?: boolean;
}

export async function writeJson(p: string, data: unknown, opts: WriteOpts = {}): Promise<{ etag: string | null }> {
  const k = key(p);
  const text = JSON.stringify(data);
  if (useLocal()) {
    const file = localFile(k);
    return withLock(file, async () => {
    let current: string | null = null;
    try {
      current = await fs.readFile(file, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    if (opts.createOnly && current !== null) throw new ConflictError("Object already exists.");
    if (opts.ifMatch && current !== null && etagOf(current) !== opts.ifMatch) throw new ConflictError();
    if (opts.ifMatch && current === null) throw new ConflictError();
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await fs.writeFile(tmp, text); // write whole file, then rename: readers never see partial JSON
    await fs.rename(tmp, file);
    return { etag: etagOf(text) };
    });
  }
  try {
    const r = await put(k, text, {
      access: "private",
      contentType: "application/json",
      addRandomSuffix: false,
      allowOverwrite: !opts.createOnly,
      ...(opts.ifMatch ? { ifMatch: strongEtag(opts.ifMatch) as string } : {}),
    });
    return { etag: r.etag ?? null };
  } catch (e) {
    const name = (e as Error)?.name ?? "";
    const msg = (e as Error)?.message ?? "";
    if (name === "BlobPreconditionFailedError" || /precondition|already exists/i.test(msg))
      throw new ConflictError(`The document was changed by someone else. [${p}: ${opts.createOnly ? "create-only" : opts.ifMatch ? "if-match " + opts.ifMatch : "overwrite"} -> ${name}: ${msg.split("\n")[0].slice(0, 160)}]`);
    throw e;
  }
}

export async function exists(p: string): Promise<boolean> {
  return (await readJson(p)) !== null;
}

export async function listKeys(prefix: string): Promise<string[]> {
  const base = key(prefix);
  const out: string[] = [];
  if (useLocal()) {
    const walk = async (dir: string) => {
      let entries: import("node:fs").Dirent[] = [];
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) await walk(full);
        else out.push(path.relative(LOCAL_ROOT, full).replaceAll("\\", "/"));
      }
    };
    await walk(LOCAL_ROOT);
    return out.filter((k) => k.startsWith(base)).map((k) => k.slice(PREFIX.length + 1));
  }
  let cursor: string | undefined;
  do {
    const res = await list({ prefix: base, cursor, limit: 1000 });
    for (const b of res.blobs) out.push(b.pathname.slice(PREFIX.length + 1));
    cursor = res.hasMore ? res.cursor : undefined;
  } while (cursor);
  return out;
}

export async function deleteKeys(paths: string[]): Promise<void> {
  if (!paths.length) return;
  if (useLocal()) {
    await Promise.all(paths.map((p) => fs.rm(localFile(key(p)), { force: true })));
    return;
  }
  await del(paths.map(key));
}

/**
 * Optimistic read-modify-write. The mutator may change the object in place or return a new one.
 * Retries on conflict so two admin edits never silently overwrite each other.
 */
export async function updateJson<T extends { version?: number }>(
  p: string,
  mutate: (doc: T) => T | void | Promise<T | void>,
  opts: { init?: () => T; retries?: number } = {},
): Promise<T> {
  const retries = opts.retries ?? 4;
  for (let attempt = 0; ; attempt++) {
    const cur = await readJson<T>(p);
    if (!cur && !opts.init) throw new Error(`Document not found: ${p}`);
    const base = cur ? cur.data : (opts.init as () => T)();
    const out = (await mutate(base)) ?? base;
    if (typeof out.version === "number") out.version += 1;
    try {
      await writeJson(p, out, cur ? { ifMatch: cur.etag } : { createOnly: true });
      return out;
    } catch (e) {
      if (e instanceof ConflictError && attempt < retries) continue;
      throw e;
    }
  }
}
