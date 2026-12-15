# UI contract (for the people writing pages)

Stack: Vite + React 19 + react-router-dom 7 + TypeScript. Pages are lazy-loaded from `src/App.tsx`
and must `export default` a component. Server code is in `server/` (read `server/routes*.ts`, `server/lifecycle.ts`
for exact request/response shapes). Shared pure code is in `src/lib/engine/*` and `src/lib/domain.ts`.

Shared building blocks: `src/components/ui.tsx`, `src/components/live/*`, `src/hooks/useLoad.ts`, `src/hooks/usePoll.ts`,
`src/lib/api.ts` (`api.get/post/put/patch/del`, `errMsg`, `newKey`), `src/lib/auth.tsx`, `src/lib/format.ts`, `src/lib/manageTypes.ts`.
