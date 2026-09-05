# CLAUDE.md

React 19 + Vite frontend. TypeScript, ESM, Tailwind CSS 4 via `@tailwindcss/vite`.

This package is `apps/web` in the pnpm/turbo workspace rooted two levels up — see the root `CLAUDE.md` for Node/pnpm pinning and workspace-wide commands. It also carries the rule that **how the code works now is not an argument** about how it should be designed — read that before answering any design question here. The commands below run from this directory; from the repo root, prefix with `pnpm --filter web run` (e.g. `pnpm --filter web run dev`).

## Project map

- `src/components/ui/` — shadcn/ui components (`components.json`: `base-nova` style, `neutral` base color, Lucide icons). Regenerate or add with the `shadcn` CLI rather than hand-rolling a primitive it already covers.
- `src/lib/` — shared helpers, including `cn()` (`clsx` + `tailwind-merge`) that `components/ui` expects for class merging.
- `@/*` resolves to `src/*` (`vite.config.ts` and `tsconfig.app.json`), matching the alias `components.json` assumes.
- `src/index.css` is where Tailwind and its CSS variables are declared; `components.json` points at it.
- `src/lib/api.ts` — `api.get`/`api.post`/`api.patch`/`api.delete`, a thin `fetch` wrapper, plus `ApiError`. Response/request types (`Session`) come from the `schemas` workspace package, not hand-declared here.
- `src/lib/jsonapi.ts` — the boundary between the wire and this app. `hotelsFrom`/`accountsFrom` flatten a JSON:API document into the flat types components hold, resolving `included` by identity; `hotelCreateDocument` and friends build the documents a write sends. Nothing above this file reads `data.attributes.name`.
- `src/lib/use-debounced-value.ts` — holds a filter box's value back until the typing stops, so "admin" is one request rather than five.
- `src/lib/auth-context.tsx` — `AuthProvider`/`useAuth`. Server state lives in TanStack Query; this only adapts the query into the `loading`/`authenticated`/`unauthenticated` union the routes and guards read.
- `tests/` — every Vitest unit/component test, mirroring `src/` (matching `apps/api`'s own `tests/` convention). `setup.ts` and `msw/` sit at its root, aliased to `@tests/*`.

## Commands

| Command                 | What it does                                  |
| ----------------------- | --------------------------------------------- |
| `pnpm run dev`          | Start the Vite dev server                     |
| `pnpm run build`        | Typecheck (`tsc -b`) and build                |
| `pnpm run lint`         | Lint with oxlint, type-aware                  |
| `pnpm run prettier`     | Format the repo (writes)                      |
| `pnpm run format:check` | Check formatting without writing              |
| `pnpm run preview`      | Serve the built output locally                |
| `pnpm run test`         | Run unit/component tests once (Vitest)        |
| `pnpm run test:watch`   | Run unit/component tests in watch mode        |
| `pnpm run test:e2e`     | Run Playwright E2E tests against a dev server |

## When testing

- Unit and component tests are Vitest + React Testing Library, living under `tests/` and mirroring `src/`'s layout rather than co-located next to the code — matching `apps/api`'s own `tests/` convention. `LoginPage.tsx`'s test is `tests/pages/LoginPage.test.tsx`, importing the component itself via the `@/*` alias. Vitest config lives in `vite.config.ts`'s `test` field, not a separate file, so it shares Vite's plugins and both the `@/*` and `@tests/*` aliases; `test.include` is scoped to `tests/**/*.test.{ts,tsx}` rather than Vitest's default glob.
- `tests/setup.ts` runs before every unit test file: it extends `expect` with `@testing-library/jest-dom` matchers, calls Testing Library's `cleanup()` after each test, and starts/stops the MSW server.
- `tests/msw/handlers.ts` holds MSW request handlers shared across tests (reached from anywhere under `tests/` via the `@tests/*` alias, e.g. `@tests/msw/server`); `tests/msw/server.ts` wires them into `msw/node`'s `setupServer`. Add handlers here as components start asserting against mocked API responses — a test can still layer `server.use(...)` for a one-off response.
- Playwright E2E specs live under `e2e/` (`playwright.config.ts`), a third tree separate from both `src/` and `tests/` — Vitest's `test.include` is scoped to `tests/**` so the two runners never pick up each other's files. `test:e2e` boots the Vite dev server itself (`webServer` in the config) against the same port `vite.config.ts` pins (3000).
- **A fixture MUST answer the way `apps/api` answers.** Every mocked collection goes through `collectionDocument` in `tests/msw/handlers.ts`, which throws above `PAGE_SIZE_MAX`. A fixture returning a whole collection in one page is describing a response the API cannot send, and it passes while the real client — which reads `links.next` — sees only the first page. That is exactly how a picker that stopped at 25 accounts shipped under a test claiming it reached 120. See spec `0021`.
- Playwright's browser binaries are a separate download (`pnpm exec playwright install`), not a package dependency — run it once per machine before `test:e2e` will launch.
- Neither `test:e2e` nor Playwright's browser install are wired into the root `test` script or CI (`.github/workflows/ci.yml`) — only the Vitest `test` script is, since Turborepo's `test` task runs whatever script is literally named `test` in each package. Wiring E2E into CI needs its own step (browser install, `apps/api` running) and is a deliberate follow-up, not an oversight.

## When fetching data

- Server state belongs in TanStack Query, not in `useState` + `useEffect`. `App.tsx` holds the single `QueryClient` (module scope, so the cache survives re-renders) and wraps everything in `QueryClientProvider`.
- Read with `useQuery`, write with `useMutation`. A mutation that changes cached data updates it in `onSuccess` (`queryClient.setQueryData`) rather than leaving the cache stale.
- The session query (`['session']`) sets `staleTime: Infinity` because the session changes only through login and logout, both of which write the cache themselves. Without it, every window refocus refetches `/auth/me`.
- Its `queryFn` resolves with `null` rather than rejecting when there is no session: logged-out is the ordinary case, not an error, and this keeps it out of the query's error state where it would read as a failure.
- Client-only state (a filter, a wizard step) does NOT belong in Query. Plain React state is right for that; there is no separate store library and none is needed yet.

## When calling the API

- **The API speaks JSON:API, and this app does not.** `/v1/hotels` and `/v1/users` answer documents — `{ data, included?, links }` — and `src/lib/jsonapi.ts` converts them at the boundary into the flat `Hotel`, `HotelWithOwner` and `Account` types components hold. A component MUST NOT read `data.attributes.…` or resolve an `included` entry itself; that is the one job this file exists to do. Writes go the other way: forms build the same flat bodies they always have, and `jsonapi.ts` wraps one into a document. `/v1/auth/*` is outside all of it and answers the shapes it always did.
- A collection is **paged**, so `useHotels`/`useUsers` are `useInfiniteQuery` and a table renders `data.pages.flatMap((page) => page.rows)`. The next page comes from following `links.next` verbatim — never from building a query with a cursor in it, which would make an opaque token this app's business.
- The filters are part of the query key, so changing one starts a fresh query rather than appending pages to the old one's results.
- **A searchable value is displayed as it is stored.** The users table shows the `admin`/`user` role rather than a translated label, so the server can match it and what matched is legible from the row that came back. A label would put a token the reader never sees behind the search — right in English by coincidence, wrong in the next locale. Translating a column means taking its matching back into this app; the two go together. See spec `0020`, which withdrew `0008`.
- **The owner picker searches the server, and merges one row the server cannot return.** `filter[unassigned]=true` excludes the hotel's current owner, because that account owns this hotel — so `OwnerPicker` adds it from `?include=owner` and matches it against the typed term itself, mirroring `filter[q]`'s case-insensitive contains over name, email and role. That local rule is the one place this app restates a server predicate; it decides whether **one already-held row** belongs in the results and MUST NOT grow into a second search. See spec `0021`.
- A combobox over a server-filtered list MUST pass `filter={null}`. base-ui filters its `items` against the input otherwise, and since an option is labelled by email while the server matches name and role too, it would drop rows the server said matched.
- Request/response types come from the `schemas` workspace package (`packages/schemas`, `"schemas": "workspace:*"`), not a hand-declared or generated duplicate. `Session` there is a live `Static<>` of the exact TypeBox schema `apps/api`'s routes validate and serialize against — the same object, not a copy kept in sync by a separate step. That includes what a mutation **sends**: `HotelBody`, `UserCreateBody` and `UserUpdateBody` are the request bodies `apps/api` validates, so a field added or renamed there fails this app's build. `admin-api.ts` MUST NOT restate a body shape locally, which is what it used to do. The rule extends to the error envelope every non-2xx response answers with: `lib/api.ts` MUST NOT hand-declare its own `{ code, message }`-shaped type, which is what it used to do until that restatement missed a field (`requestId`) and let a fixture drift from a code `apps/api` had never sent. `ERROR_CODES`, `errorDocumentSchema`'s type and `ERROR_SCHEMA_ID` all live in `packages/schemas/src/errors.ts`.
- A rule the API also enforces comes from `schemas` too, at runtime rather than as a type: the register and admin-user forms apply its `EMAIL_PATTERN`/`EMAIL_MAX_LENGTH` rather than zod's `.email()`, which accepted addresses `apps/api` answers 400 to. Restating an API rule in zod's own vocabulary is the bug this replaced, so a form MUST spell such a rule with the shared value, never with zod's nearest equivalent.
- `Role` (`auth-context.tsx`) is `Session['role']`, structurally derived — `packages/schemas`' `roleSchema` is a `Type.Enum(['admin', 'user'])`, so this is already the narrow union with no cast needed.
- `api.get<T>(path)`/`api.post<T>(path, body, csrfToken)` (`src/lib/api.ts`) are a plain `fetch` wrapper: pass the shared type as `T` at the call site (`api.get<Session>('/v1/auth/me')`). A path is **whole**, version segment included: the client adds no prefix, so a link the API issued — a collection's `links.next` — is passed straight back with nothing stripped off it. A failed request throws `ApiError`, built from the first object in `schemas`' `ErrorDocument` — `status`, `code`, `message` (the error's `detail`) and, when the body carried one, `requestId` (its `id`). It keeps the whole `errors` array for the day the API sends several. A response that is not a well-formed document (a non-JSON gateway error, a body with no `errors`) still throws `ApiError`, with `code: ERROR_CODES.UNKNOWN` — `response.json()` never escapes `request()` as a raw exception.
- What this does **not** catch at compile time: the path string itself. `packages/schemas` shares data _shapes_, not which paths or methods `apps/api` actually serves — a typo'd or removed path still compiles, and only 404s the first time it's actually called. This was a deliberate tradeoff over generating a client from `apps/api`'s OpenAPI document (tried and reverted — see git history on this file): that approach caught a wrong path at compile time too, but request/response _shape_ drift went undetected until a manual regeneration step, which is the more dangerous failure mode of the two since it fails silently rather than 404ing immediately. If path/method drift becomes a real problem in practice, revisit rather than assume the current tradeoff is final.
- `packages/schemas` is consumed as its **compiled** `dist/` output (`main`/`types` point there), not raw `src/`. Plain `node` (`apps/api`'s production `dist/index.js`) does not resolve a `.js`-suffixed relative import to a sibling `.ts` file the way `tsx`/`tsc`/Vite do, so raw-source export breaks the compiled server at runtime even though it type-checks and works under `tsx`/`vite dev`. A root `pnpm run dev` runs `packages/schemas`' own `dev` (`tsc --watch`) alongside this app's and `apps/api`'s dev servers, so a schema change flows through automatically — see `packages/schemas/CLAUDE.md`.

## When linting

- oxlint is configured with the `react`, `typescript`, `oxc`, `unicorn` and `import` plugins (`.oxlintrc.json`), not ESLint. `options.typeAware: true` enables rules needing real type information (e.g. `typescript/no-floating-promises`), backed by the `oxlint-tsgolint` devDependency rather than `tsc` — oxlint calls this mode experimental.
- `react/only-export-components` allows a constant export alongside a component (`allowConstantExport: true`) — shadcn's own components (e.g. `buttonVariants` beside `Button`) rely on this; don't tighten it without checking those files still pass.
- `react/react-in-jsx-scope` is off: this project uses the automatic JSX runtime (`"jsx": "react-jsx"` in `tsconfig.app.json`), so no `React` import is ever in scope, and the rule's premise doesn't hold here.
- `import/no-unassigned-import` allows `**/*.css` and `@testing-library/jest-dom/vitest`: both are side-effect imports (a CSS import, and `tests/setup.ts` extending `expect` with jest-dom matchers) with nothing to assign.
- Formatting is entirely Prettier's job (`.prettierrc`, matching `apps/api`'s) — oxlint owns no stylistic rules.
