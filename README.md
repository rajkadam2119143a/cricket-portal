# Underarm Cricket Tournament Portal

A mobile-first portal for running short-format underarm / tape-ball cricket tournaments: organizers set up
tournaments, rules, teams and fixtures; a scorekeeper records every ball; the portal calculates scorecards,
the points table, net run rate (NRR), awards and the champion; spectators follow live scores.

**Stack:** React 19 + TypeScript (Vite single-page app) · Vercel Functions (`/api`) · **Vercel Blob** for storage.
**There is no database.** All durable data is versioned JSON in a *private* Blob store, reached only from server code.

```
src/            React app (pages, components) + shared pure code
  lib/engine/     scoring engine, rules, standings/NRR, awards, placements, committee logic (pure, unit-tested)
  lib/domain.ts   persisted document types
server/         API implementation (framework-agnostic: Request -> Response)
api/[...path].ts  the single Vercel Function that serves every /api/* route
tests/          86 automated tests (engine + a full API lifecycle test)
scripts/        seed.mts (local demo data), blob-smoke.mts (verify your real Blob store)
docs/           ASSUMPTIONS.md (ambiguities, defaults, limitations), UI-CONTRACT.md
```

## Run it locally

```bash
npm install
npm run seed      # optional: demo tournament in ./.data (local development only)
npm run dev       # http://localhost:5173
```

With no `BLOB_READ_WRITE_TOKEN`, the dev server stores data in `./.data` (a development-only adapter that refuses to
run in production). First-run admin in dev: `admin@example.com` / `admin-password-123`
(seed users: `scorer@`, `committee1@`, `committee2@`, `captain@example.com` / `demo-password-123`).

```bash
npm test          # engine + API tests (run from a shell whose path uses the drive letter in upper case, e.g. C:\...)
npm run typecheck
npm run build
npm run check:design   # TGIT design-system linter (tokens only)
```

## Deploy to Vercel (from your GitHub repo)

1. Push this project to `git@github.com:rajkadam2119143a/cricket-portal.git` (see "Git" below).
2. In Vercel: **Add New → Project → Import** the GitHub repo. Framework preset: **Vite** (detected from `vercel.json`).
3. **Create a Blob store:** Project → **Storage → Create → Blob → access: Private**, connect it to the project for
   *Production, Preview and Development*. Vercel adds `BLOB_READ_WRITE_TOKEN` automatically.
   (Use separate stores — or `PORTAL_PREFIX` — for preview and production so test data never mixes with real data.)
4. **Environment variables** (Project → Settings → Environment Variables; names are in `.env.example`):
   | Name | Purpose |
   |---|---|
   | `SESSION_SECRET` | 32+ random characters (`openssl rand -base64 48`) – signs login cookies |
   | `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | creates the first administrator on first sign-in *only while no users exist* |
   | `CRON_SECRET` | protects the daily retention job (Vercel Cron sends it as a Bearer token) |
   | `NEXT_PUBLIC_SITE_URL` | optional |
5. Deploy. Open the site → **Sign in** with the admin email/password → change the password under *Account*.
6. **Verify the store once:** `vercel env pull .env.local` then
   `npx tsx --env-file=.env.local scripts/blob-smoke.mts` — it checks private read-after-write, create-only writes,
   ETag-conditional writes, concurrency and listing against your real store. Do this before the first tournament.
7. Check `https://<your-site>/api/health` → `{"ok":true,"storage":"vercel-blob"}`.

`vercel.json` already contains the SPA rewrite, the function duration and a daily cron
(`/api/cron/retention`) that soft-deletes expired archives and purges after the recovery window.

### Git

```bash
git init -b main
git add .
git commit -m "Initial portal"
git remote add origin git@github.com:rajkadam2119143a/cricket-portal.git
git push -u origin main
```
`.env*` files, `.data/` and `node_modules/` are git-ignored. Never commit real credentials.

## How data is stored (and its limits)

Vercel Blob is object storage, **not** a transactional database. The design works around that:

- **Event log is the source of truth.** Every ball is an immutable object
  `tournaments/{id}/matches/{match}/events/000123.json`, written create-only. `snapshot.json` is derived and can be rebuilt
  by replaying events (`POST /api/matches/:id/rebuild`, or automatically after an interrupted write).
- **One scorer per match**, a `version` (= last sequence number) checked on every write → a stale device gets
  `409 STALE_VERSION` with the current version; `idempotencyKey` makes a network retry safe (no double-counted runs).
- **Read-modify-write documents** (tournament, teams, fixtures, users, cases, audit) use ETag-conditional writes with retry.
- Public readers only ever see the last fully written snapshot. Corrections append `undo` / `correction` events; nothing is mutated.
- If you later need several simultaneous scorers, heavy traffic, search or true transactions, use a real database
  (the brief calls this out too) rather than emulating one with shared JSON files.

## Roles

Administrator · Organizer · Scorekeeper · Rules-committee member (chair / voting / observer) · Team captain · public visitor.
Every write is authorized on the server; hiding a button is never the control. Cookies are `HttpOnly; SameSite=Lax; Secure`,
state-changing calls require a same-origin JSON request (CSRF defence), login is rate limited, passwords are scrypt-hashed.

See **`docs/ASSUMPTIONS.md`** for the rule defaults I chose where the brief was ambiguous, what is deliberately not
included yet, and what you should verify before calling this production-ready.
