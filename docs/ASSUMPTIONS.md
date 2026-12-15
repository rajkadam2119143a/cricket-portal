# Assumptions, defaults, limitations

The brief asks for ambiguities in local underarm rules to be identified and for configurable defaults. Everything below
is a **default in the "Professional Underarm" baseline that the committee can change** — none is hard-coded as a universal rule.

## Rule defaults chosen (all in `src/lib/engine/rules.ts`)

| Topic | Default | Why / note |
|---|---|---|
| Overs / XI / squad | 6 overs, 8-a-side, squad 12, max 2 overs per bowler | typical short street format |
| Wicket limit | playing XI − 1 | brief says "commonly XI − 1" |
| Wide / no-ball | 1 run each, **not** a legal ball; no-ball *is* a ball faced | brief default; configurable penalty runs and legality |
| Byes / leg-byes | team extras; not charged to the bowler or batter | brief default |
| Boundaries | taps of 4 / 6 are "boundary" (no running); a *run* four is a separate toggle | brief: boundary = flag on batter runs |
| After a wicket | new batter takes the **dismissed batter's end**; no runs count on a catch | the brief leaves crossing to local rules → `newBatterPosition`, `runsCountOnCatch` |
| Over end | batters change ends | `overEndSwitch` |
| Bowler rotation | no consecutive overs by one bowler | `consecutiveOversByBowler` |
| Tie | super over (1 over, 2 wickets, max 1) then a **tie** | `tiePolicy`, `superOverLimit`, `afterSuperOverTied` (can send to committee) |
| Points | win 2, tie 1, no result 1, loss 0, no bonus | all configurable; bonus criteria off |
| Tie-break order | points > NRR > wins > head-to-head > runs scored; still level = **shared rank** | never alphabetical |
| NRR | conventional; **all-out innings use the full overs quota**; target-reached uses actual balls; no-result/abandoned/forfeit and super overs excluded | documented on the rules page and in "How was this calculated?" |
| Strike-rate / economy awards | min 30 balls faced / 12 balls bowled | configurable |
| Player of the Match | 1 per run + 20 per wicket + 10 per catch/stumping/run-out; **provisional** until the scorekeeper confirms fielding credits | locked once the first match begins |
| Committee | majority, quorum 2, chair casting vote, abstain allowed, involved members recuse | configured per tournament before publication |

Rule amendments after play starts need a committee approval, a reason and an effective time; each match stores a **frozen copy of
the ruleset it was played under**, and standings use each match's own rules, so completed matches are never silently re-scored.

## Decisions on the architecture

- **React (Vite SPA) + one Vercel Function** (`api/index.js` (bundled from `server/vercelEntry.ts`)) instead of Next.js — as you asked for plain React. One function keeps you far
  inside plan function limits.
- **Authentication** is built in (email + password, scrypt, signed `HttpOnly` cookie) rather than Auth.js/an external IdP, so the app deploys with
  no extra service. It has no email-based password reset or MFA; swap in an IdP if you need them (all permission checks go through `server/perm.ts`).
- **Event objects** use one sequence per match (`events/000123.json`) rather than per-innings folders; innings are derived. This keeps the
  "append, then update snapshot" protocol simple and totally ordered.
- **Private store only.** Public pages are served through the API (sanitised fields) — there are no public blobs. Team/player contact details never leave
  organizer endpoints.
- **Images:** logos, banners, badges and photos are `https://` links, not uploads (no file-handling attack surface). Add an upload route with type/size validation if you want uploads.

## Not included yet (be aware)

- Two innings per team (the schema only allows 1; super overs are supported).
- Powerplay and weather-reduced-overs recalculation (a fixture can be created with fewer overs; no Duckworth-Lewis style target revision).
- Automatic knockout seeding. Knockout fixtures (semi-final / third place / final) are created by the organizer; the champion, runner-up and
  (only if a third-place match exists) third place are then **derived** from those results. Ties in a final follow the configured tie policy, else co-champions.
- Offline scoring queue (optional in the brief). The console shows saved / saving / not-saved and retries with the *same* idempotency key, but never claims an
  unsynced ball as official.
- Email notifications (retention warnings appear on the organizer dashboard and set a `notifiedAt` flag), PDF summary export (JSON and CSV exports exist).
- In-memory rate limiting is per function instance; add Vercel Firewall rate-limit rules for real protection.
- A retired-hurt batter cannot return to bat.

## Verify before calling it production-ready

1. `scripts/blob-smoke.mts` against your real Blob store (I could only run the same checks against the local development adapter in this environment).
2. Play a full demo tournament on a Preview deployment with real phones: score, undo, kill the network mid-over, committee vote, archive/restore.
3. Review the rule defaults above with your organizers; agree the local underarm conventions (crossing on catches, free hit, last-man-standing) and set them in the baseline.
4. Set `SESSION_SECRET`, change the bootstrap admin password, and remove `ADMIN_PASSWORD` from the environment after first sign-in.
5. Known design-system gaps flagged by TGIT: field borders (Grey 200 on white) and placeholder contrast are below the 3:1 / 4.5:1 targets — raise centrally, not per project.
