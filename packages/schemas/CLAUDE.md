# CLAUDE.md

TypeBox schemas shared between `apps/api` and `apps/web`. No app-specific code — if something isn't genuinely used by both, it belongs in the app that uses it, not here.

This package is `packages/schemas` in the pnpm/turbo workspace rooted one level up — see the root `CLAUDE.md` for Node/pnpm pinning and workspace-wide commands.

## Project map

- `src/roles.ts` — `ROLES`, `Role`, `roleSchema`. The one place `'admin' | 'user'` is declared; `apps/api`'s CHECK constraint (`users.ts`) is what actually enforces it at the database.
- `src/email.ts` — `EMAIL_PATTERN`, `EMAIL_MAX_LENGTH`, `emailSchema`. The one place a stored address's rule is declared: `apps/api` reads the schema, `apps/web` reads the pattern its own resolver needs. Everything here stays schema-shaped — a validation helper would make this package's name a lie, and both consumers can state the rule declaratively without one.
- `src/list.ts` — `listResponseSchema`/`List<T>`, the shape every collection endpoint answers with: `{items}`, every row, no cursor and no count. `apps/api` builds its list responses from the factory and `apps/web` names what it receives with `HotelList`/`AccountList`, so neither restates the other's shape. See spec `0017` for why these collections do not paginate.
- `src/session.ts` — `sessionResponseSchema`/`Session`, the shape `apps/api`'s `/v1/auth/*` routes answer with and `apps/web`'s `AuthProvider` expects, plus `registerBodySchema`/`loginBodySchema` and their types, the two bodies it posts to get one. Login's is deliberately looser than register's and does NOT use `emailSchema`.
- `src/hotel.ts` — `hotelResponseSchema`/`Hotel`, the shape `apps/api`'s `/v1/hotels*` routes answer with and `apps/web`'s admin UI renders, plus `hotelBodySchema`/`HotelBody`, the shape its form sends. The response **embeds its owner** and carries no `ownerId`; the body still names one, because an owner is set by reference and read embedded. That owner object is `Type.Pick`ed from `src/account.ts`'s `accountSchema` rather than restated, so what a hotel says about an account cannot drift from what `/v1/users` says about it — the one place a schema here reads another.
- `src/account.ts` — `accountSchema`/`Account`, the shape `apps/api`'s `/v1/users*` routes answer with and `apps/web`'s admin UI renders, plus `userCreateBodySchema`/`userUpdateBodySchema` and their types, the shapes its forms send.
- `src/errors.ts` — `ERROR_CODES`/`ErrorCode`, the whole vocabulary `apps/api` throws by name and `apps/web` branches on by name, plus `errorResponseSchema`/`ErrorResponse`, the envelope every non-2xx response answers with, and `ERROR_SCHEMA_ID`, the `addSchema()` registration id `apps/api`'s own `Type.Ref` response map resolves against. `ERROR_CODES` carries no `typebox` in its own graph, the same separation `email.ts` relies on: `apps/web` importing it at runtime measured at +592B and zero `typebox` in the built bundle, comparable to `email.ts`'s own +3.4KB.
- `src/index.ts` — barrel. A new schema file MUST be re-exported here to be reachable as `import { x } from 'schemas'`.

## Commands

| Command                 | What it does                                                       |
| ----------------------- | ------------------------------------------------------------------ |
| `pnpm run build`        | Compile `src/` to `dist/` once — consumers import this, not `src/` |
| `pnpm run dev`          | `tsc --watch`: recompile `dist/` on every save                     |
| `pnpm run typecheck`    | `tsc --noEmit`                                                     |
| `pnpm run lint`         | Lint with oxlint, type-aware                                       |
| `pnpm run prettier`     | Format the package (writes)                                        |
| `pnpm run format:check` | Check formatting without writing                                   |

## When changing a schema here

- A root `pnpm run dev` runs this package's own `dev` (`tsc --watch`) alongside `apps/api`'s and `apps/web`'s dev servers (`turbo.json`'s persistent `dev` task), so a change here flows through without restarting anything by hand: `tsc --watch` recompiles `dist/` on save, `apps/api`'s `tsx watch` notices the recompiled `dist/*.js` and restarts itself, and `apps/web`'s types update as soon as `dist/index.d.ts` changes — verified live by widening `roleSchema`, watching `apps/api` auto-restart and serve the new value, and confirming `tsc` picked up the new type on the `apps/web` side, with no dev server touched by hand.
- `apps/api`'s and `apps/web`'s own `dev` tasks don't depend on this package's `dev` (watch) — they depend on its one-shot `build` (`dependsOn: ["^build"]`), so they still start correctly with a fresh, correct `dist/` even if this package's watcher was never running.
- Package exports/`types` point at `dist/index.js`/`dist/index.d.ts`, deliberately not `src/index.ts`. Vite and `tsx` would resolve raw TypeScript source fine, but plain `node` — what runs `apps/api`'s compiled production build — does not follow a `.js`-suffixed relative import to a sibling `.ts` file the way TypeScript's own tooling does. Pointing at compiled output is what keeps `apps/api`'s production runtime working, not just its typecheck.
- A schema exported here MUST be genuinely used by both `apps/api` and `apps/web`, though rarely in the same form: the usual shape is `apps/api` validating with the schema while `apps/web` takes its `Static<>` type. **Every request body `apps/web` sends is therefore contract**, not just the responses it reads — it posts these bodies as surely as `apps/api` validates them. Typing one by hand on the client instead is how `UserUpdateInput` came to permit `{}` that `apps/api` refuses. An `apps/api`-only schema — one no request from `apps/web` ever carries — stays in `apps/api`; moving something here that only one side uses is restating "shared" as a claim the code doesn't back up.
- `apps/web` imports the **schemas** here `type`-only (`import type { Session } from 'schemas'`) — it needs the shape, not the runtime TypeBox object, and a runtime import of one would pull `typebox` into the browser bundle for no benefit, since `apps/web` never calls `Value.Check` against them. It does import `src/email.ts`'s `EMAIL_PATTERN`/`EMAIL_MAX_LENGTH` at runtime, which is the exception that proves the rule: a regex and a number carry no `typebox` in their own graph, so Vite tree-shakes `emailSchema` and the rest away — measured at +3.4KB and zero `typebox` in the built bundle. A new runtime export MUST be dependency-free like those two, and the bundle MUST be re-measured if that is not obvious.
