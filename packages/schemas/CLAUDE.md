# CLAUDE.md

TypeBox schemas shared between `apps/api` and `apps/web`. No app-specific code — if something isn't genuinely used by both, it belongs in the app that uses it, not here.

This package is `packages/schemas` in the pnpm/turbo workspace rooted one level up — see the root `CLAUDE.md` for Node/pnpm pinning and workspace-wide commands.

## Project map

- `src/roles.ts` — `ROLES`, `Role`, `roleSchema`. The one place `'admin' | 'user'` is declared; `apps/api`'s CHECK constraint (`users.ts`) is what actually enforces it at the database.
- `src/session.ts` — `sessionResponseSchema`/`Session`, the shape `apps/api`'s `/v1/auth/*` routes answer with and `apps/web`'s `AuthProvider` expects.
- `src/index.ts` — barrel. A new schema file MUST be re-exported here to be reachable as `import { x } from 'schemas'`.

## Commands

| Command                 | What it does                                                  |
| ----------------------- | ------------------------------------------------------------- |
| `pnpm run build`        | Compile `src/` to `dist/` — consumers import this, not `src/` |
| `pnpm run typecheck`    | `tsc --noEmit`                                                |
| `pnpm run lint`         | Lint with oxlint, type-aware                                  |
| `pnpm run prettier`     | Format the package (writes)                                   |
| `pnpm run format:check` | Check formatting without writing                              |

## When changing a schema here

- **This package has no watch mode.** `apps/api`'s `dev` (`tsx watch`) and `apps/web`'s `dev` (`vite`) both resolve `schemas` through its compiled `dist/`, not `src/` — a change here needs `pnpm run build` (from this directory, `pnpm --filter schemas run build`, or a root `pnpm run build`, which builds this first via `turbo.json`'s `dependsOn: ["^build"]`) before either dev server picks it up.
- Package exports/`types` point at `dist/index.js`/`dist/index.d.ts`, deliberately not `src/index.ts`. Vite and `tsx` would resolve raw TypeScript source fine, but plain `node` — what runs `apps/api`'s compiled production build — does not follow a `.js`-suffixed relative import to a sibling `.ts` file the way TypeScript's own tooling does. Pointing at compiled output is what keeps `apps/api`'s production runtime working, not just its typecheck.
- A schema exported here MUST be genuinely used by both `apps/api` and `apps/web`. `apps/api`-only schemas (`registerBodySchema`, `loginBodySchema` in `apps/api/src/routes/auth/auth.schema.ts`) stay there — moving something here that only one side uses is restating "shared" as a claim the code doesn't back up.
- `apps/web` only ever imports `type`-only (`import type { Session } from 'schemas'`) — it needs the shape, not the runtime TypeBox schema object. Keep call sites that way: a runtime import would pull `typebox` into the browser bundle for no benefit, since `apps/web` never calls `Value.Check`/`Value.Assert` against these schemas today.
