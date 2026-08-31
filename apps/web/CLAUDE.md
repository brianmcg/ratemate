# CLAUDE.md

React 19 + Vite frontend. TypeScript, ESM, Tailwind CSS 4 via `@tailwindcss/vite`.

This package is `apps/web` in the pnpm/turbo workspace rooted two levels up — see the root `CLAUDE.md` for Node/pnpm pinning and workspace-wide commands. The commands below run from this directory; from the repo root, prefix with `pnpm --filter web run` (e.g. `pnpm --filter web run dev`).

## Project map

- `src/components/ui/` — shadcn/ui components (`components.json`: `base-nova` style, `neutral` base color, Lucide icons). Regenerate or add with the `shadcn` CLI rather than hand-rolling a primitive it already covers.
- `src/lib/` — shared helpers, including `cn()` (`clsx` + `tailwind-merge`) that `components/ui` expects for class merging.
- `@/*` resolves to `src/*` (`vite.config.ts` and `tsconfig.app.json`), matching the alias `components.json` assumes.
- `src/index.css` is where Tailwind and its CSS variables are declared; `components.json` points at it.
- `src/lib/api-types.gen.ts` — request/response types generated from `apps/api`'s own OpenAPI document, not hand-declared. Regenerate with `pnpm run gen:api-types`; do not hand-edit.
- `src/lib/api.ts` — the `openapi-fetch` client (`apiClient`), typed against `api-types.gen.ts`, plus `ApiError`/`raise()` for turning its `{ error }` result back into a thrown error.

## Commands

| Command                  | What it does                                                             |
| ------------------------ | ------------------------------------------------------------------------ |
| `pnpm run dev`           | Start the Vite dev server                                                |
| `pnpm run build`         | Typecheck (`tsc -b`) and build                                           |
| `pnpm run lint`          | Lint with oxlint, type-aware                                             |
| `pnpm run prettier`      | Format the repo (writes)                                                 |
| `pnpm run format:check`  | Check formatting without writing                                         |
| `pnpm run preview`       | Serve the built output locally                                           |
| `pnpm run test`          | Run unit/component tests once (Vitest)                                   |
| `pnpm run test:watch`    | Run unit/component tests in watch mode                                   |
| `pnpm run test:e2e`      | Run Playwright E2E tests against a dev server                            |
| `pnpm run gen:api-types` | Regenerate `src/lib/api-types.gen.ts` from `apps/api`'s OpenAPI document |

## When testing

- Unit and component tests are Vitest + React Testing Library, co-located next to the code as `*.test.ts(x)`. Vitest config lives in `vite.config.ts`'s `test` field, not a separate file, so it shares Vite's plugins and the `@/*` alias.
- `src/test/setup.ts` runs before every unit test file: it extends `expect` with `@testing-library/jest-dom` matchers, calls Testing Library's `cleanup()` after each test, and starts/stops the MSW server.
- `src/test/msw/handlers.ts` holds MSW request handlers shared across tests; `src/test/msw/server.ts` wires them into `msw/node`'s `setupServer`. Add handlers here as components start asserting against mocked API responses — a test can still layer `server.use(...)` for a one-off response.
- Playwright E2E specs live under `e2e/` (`playwright.config.ts`), not under `src/` — Vitest's config excludes `e2e/**` so the two runners never pick up each other's files. `test:e2e` boots the Vite dev server itself (`webServer` in the config) against the same port `vite.config.ts` pins (3000).
- Playwright's browser binaries are a separate download (`pnpm exec playwright install`), not a package dependency — run it once per machine before `test:e2e` will launch.
- Neither `test:e2e` nor Playwright's browser install are wired into the root `test` script or CI (`.github/workflows/ci.yml`) — only the Vitest `test` script is, since Turborepo's `test` task runs whatever script is literally named `test` in each package. Wiring E2E into CI needs its own step (browser install, `apps/api` running) and is a deliberate follow-up, not an oversight.

## When calling the API

- `apps/api`'s own OpenAPI document is the source of truth for request/response shapes — do not hand-declare a type this app already generates one for.
- Regenerating is two steps, in order: `pnpm --filter api run openapi:export` (writes `apps/api/openapi.json`; needs Postgres and Redis reachable), then `pnpm run gen:api-types` here. Do this whenever a route's schema changes in `apps/api`, not just when adding a new call site — a changed response shape otherwise goes unnoticed until it breaks at runtime.
- `apiClient.GET`/`.POST` (from `src/lib/api.ts`) are typed by path string against `paths` from `api-types.gen.ts` — an unknown path or a body that doesn't match the route's schema is a compile error, not a runtime one.
- A failed request resolves as `{ error }` rather than rejecting; call `raise(response.status, error)` to turn that into a thrown `ApiError`, matching what the rest of the app expects to catch.
- `apps/api` types `role` as `string` in its session schema (`auth.schema.ts`, `users.schema.ts`), not as an enum, even though only `'admin'` and `'user'` are ever written (`users.ts`'s CHECK constraint). `auth-context.tsx`'s `Session` type narrows it back to `Role` at the boundary — this is a deliberate, documented cast, not an oversight, and the two `no-unsafe-type-assertion` lint warnings it produces are expected. Widening `apps/api`'s schema to `Type.Enum(['admin', 'user'])` would remove the need for this, matching that codebase's own stated convention for a closed set of strings, but is out of scope for this app to decide unilaterally.

## When linting

- oxlint is configured with the `react`, `typescript`, `oxc`, `unicorn` and `import` plugins (`.oxlintrc.json`), not ESLint. `options.typeAware: true` enables rules needing real type information (e.g. `typescript/no-floating-promises`), backed by the `oxlint-tsgolint` devDependency rather than `tsc` — oxlint calls this mode experimental.
- `react/only-export-components` allows a constant export alongside a component (`allowConstantExport: true`) — shadcn's own components (e.g. `buttonVariants` beside `Button`) rely on this; don't tighten it without checking those files still pass.
- `react/react-in-jsx-scope` is off: this project uses the automatic JSX runtime (`"jsx": "react-jsx"` in `tsconfig.app.json`), so no `React` import is ever in scope, and the rule's premise doesn't hold here.
- `import/no-unassigned-import` allows `**/*.css` and `@testing-library/jest-dom/vitest`: both are side-effect imports (a CSS import, and `src/test/setup.ts` extending `expect` with jest-dom matchers) with nothing to assign.
- Formatting is entirely Prettier's job (`.prettierrc`, matching `apps/api`'s) — oxlint owns no stylistic rules.
