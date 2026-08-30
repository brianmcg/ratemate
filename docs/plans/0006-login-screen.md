# Implementation Plan: Login screen

**Spec:** `docs/specs/0006-login-screen.md`
**Status:** complete. All five tasks landed on `feat/login-screen`; Checkpoint C passed
2026-08-31.

## Overview

Six tasks, ordered so `apps/web` stays buildable and typechecked after every one. The work adds
session plumbing (an API client and an `AuthProvider` that calls `GET /me` on mount), then
React Router with a role-based guard, then the login form itself, then the two placeholder
dashboards with a logout button.

## Architecture decisions

- **The API client and `AuthProvider` land before any routing exists (Task 2).** They have no
  independent UI, so Task 2 temporarily renders raw session status text in `App.tsx` to make the
  `/me`-on-mount flow observable in a browser. Task 3 deletes that placeholder and replaces it
  with real routes. Spec `0001`'s plan used the same move — a temporary test route in its Task 6
  — for the same reason: prove the choke point works before anything depends on it.
- **Routing (Task 3) ships with dumb placeholder pages, before the login form (Task 4).** The
  unauthenticated redirect (`/`, `/dashboard`, `/admin` → `/login`) is fully verifiable with no
  working login yet. The authenticated and wrong-role redirects are not — they need a real
  session — so that verification is deferred to Task 4's checkpoint, once login actually works.
- **Dashboard/admin content (Task 5) is its own task, after login is functional.** Its
  acceptance criteria (shows the right email, right role, logout works) can't be checked without
  a way to get a session in the first place.
- **Task 1 installs every new dependency and shadcn primitive up front**, even the ones later
  tasks consume (`Form`, used only in Task 4). Splitting dependency installation across tasks
  would mean re-running `pnpm install` mid-slice for no benefit — nothing here is large enough to
  make a partial install worth it.

## Dependency graph

```text
T1 deps + scaffolding ─── independent, ship first
        │
        ├── T2 api client + auth context
        │           │
        │           ├── T3 routing + guard + placeholder pages
        │           │           │
        │           │           └── T4 login form
        │           │                     │
        │           │                     └── T5 dashboard/admin content + logout
        │           │                               │
        └───────────┴───────────────────────────────┴── T6 CORS/dev-port verification + docs
```

---

## Phase 1: Foundation

### Task 1: Dependencies, shadcn primitives, dev environment — DONE

**Deviation:** the shadcn CLI's `form` registry item is an empty stub for this project's
`base-nova` style (no files, no dependencies) — it doesn't exist for this registry the way the
classic RHF-bound `Form` component does. Task 4 uses `react-hook-form` directly with `Input`
and `Label` instead of a shadcn `Form` wrapper.

**Description:** Everything later tasks need installed and configured, with no behavior change
yet. `App.tsx` still renders the placeholder `<Button>`.

**Acceptance criteria:**

- [x] `react-router`, `react-hook-form`, `zod`, `@hookform/resolvers` added to
      `apps/web/package.json`.
- [x] shadcn `Input`, `Label`, `Card`, `Alert` primitives added via the shadcn CLI into
      `src/components/ui/` (`Form` does not exist for this registry — see Deviation above).
- [x] `vite.config.ts` sets `server.port = 3000` and `server.strictPort = true`.
- [x] `apps/web/.env.example` exists with `VITE_API_URL=http://localhost:8080`.
- [x] `apps/web/src/vite-env.d.ts` declares `VITE_API_URL` on `ImportMetaEnv`.

**Verification:**

- [x] `pnpm --filter web run build`, `lint`, `typecheck`, `format:check` all pass.
- [x] `pnpm --filter web run dev` binds `http://localhost:3000` (not 5173).
- [x] App still renders the existing placeholder button — no behavior change.

**Dependencies:** None.

**Files:** `apps/web/package.json`, `apps/web/vite.config.ts`, `apps/web/.env.example`,
`apps/web/src/vite-env.d.ts`, `apps/web/src/components/ui/{input,label,card,alert}.tsx`

**Scope:** S

### Checkpoint A — foundation

- [ ] All web gates pass (`pnpm --filter web run {build,lint,typecheck,format:check}`).
- [ ] Dev server runs on port 3000.
- [ ] Review before building session logic on top of it.

---

## Phase 2: Session plumbing

### Task 2: API client and AuthProvider — DONE

**Deviation:** `api.ts`'s base URL had no runtime fallback for a missing `VITE_API_URL`,
contradicting its own `.env.example` comment ("runs with no `.env` at all"). Found while
manually verifying (no `apps/web/.env` existed yet) and fixed with `|| 'http://localhost:8080'`,
matching `apps/api`'s "everything has a development default" convention.

**Description:** `src/lib/api.ts` (fetch wrapper, `ApiError`) and `src/lib/auth-context.tsx`
(`AuthProvider`, `useAuth`) per the spec's Session state and API client sections. Temporarily
wired into `App.tsx` — replacing the placeholder button with raw session-status text — purely
so the `/me`-on-mount call is observable. `App.tsx`'s real structure (routes) doesn't exist
until Task 3, which removes this placeholder.

**Acceptance criteria:**

- [x] `api.ts`: every request sets `credentials: 'include'`; `ApiError` carries `{ status,
      code }` parsed from the response body; base URL from `VITE_API_URL`, with a
      `localhost:8080` fallback (see Deviation).
- [x] `auth-context.tsx`: `AuthState` is `'loading' | 'authenticated' | 'unauthenticated'` as
      specced; `GET /me` runs once on mount; `login()` and `logout()` exist and match the
      spec's behavior (logout clears state even if the request fails).
- [x] Session state, including `csrfToken`, lives only in React state — nothing is written to
      `localStorage` or `sessionStorage`.

**Verification:**

- [x] `pnpm --filter web run build` (this app has no separate `typecheck` script — `tsc -b` runs
      as part of `build`) passes.
- [x] Manual, real browser (headless Chrome, not just curl): loaded `http://localhost:3000/`
      logged out — rendered `<p>unauthenticated</p>`, confirming `GET /me` ran and 401'd.
- [x] Manual: logged in as the seeded admin via a fetch from the same origin (`credentials:
      'include'`), then reloaded `/` in the same browser profile — rendered
      `<p>authenticated as admin@example.com (admin)</p>`.

**Dependencies:** T1.

**Files:** `apps/web/src/lib/api.ts`, `apps/web/src/lib/auth-context.tsx`,
`apps/web/src/App.tsx` (temporary)

**Scope:** M

---

## Phase 3: Routes and the login form

### Task 3: Routing, role guard, placeholder pages — DONE

**Description:** Real `App.tsx`: `BrowserRouter` wraps `AuthProvider`, `Routes` for `/login`,
`/dashboard`, `/admin`, `/`. `ProtectedRoute` implements the guard table from the spec.
`LoginPage`, `DashboardPage`, `AdminPage` exist but are static placeholders — `LoginPage` has no
working form yet (Task 4 fills it in); the dashboards just render a fixed string (Task 5 fills
them in). This removes the Task 2 placeholder from `App.tsx`.

**Acceptance criteria:**

- [x] `ProtectedRoute` redirects an unauthenticated caller to `/login` from `/dashboard` and
      `/admin`.
- [x] `/` redirects to `/login` while unauthenticated.
- [x] While the initial `/me` call is in flight, `/login` and the guarded routes render a
      loading state, not a premature redirect.
- [x] `LoginPage` is reachable directly; it renders (a static placeholder is fine for now).

**Verification:**

- [x] `pnpm --filter web run build`, `lint`, `format:check` all pass (no separate `typecheck`
      script — see Task 2's note).
- [x] Manual, real browser (headless Chrome, fresh profile per check, no cookie): `/`,
      `/dashboard`, `/admin`, and `/login` all rendered the login placeholder card.
- [x] Manual: with `--virtual-time-budget=1` (dumping the DOM before `GET /me` resolves),
      `/dashboard` rendered `Loading…`, confirming the guard doesn't redirect prematurely.

**Dependencies:** T2.

**Files:** `apps/web/src/App.tsx`, `apps/web/src/components/ProtectedRoute.tsx`,
`apps/web/src/pages/LoginPage.tsx`, `apps/web/src/pages/DashboardPage.tsx`,
`apps/web/src/pages/AdminPage.tsx`

**Scope:** M

### Task 4: Login form — DONE

**Deviation:** the plan called for success to "navigate to `/` and let the guard route to the
correct dashboard." The shipped version skips that hop: `LoginPage` already reads `useAuth()`
itself (to redirect away when already authenticated), so once `login()` resolves and context
flips to `authenticated`, the same in-component check renders `<Navigate
to={dashboardPathForRole(...)} />` directly — one redirect instead of two. Same end state, no
`/` bounce.

**Description:** Fill in `LoginPage` for real: `react-hook-form` + the `zod` schema from the
spec, calling `useAuth().login()`, with the client-side error-mapping table (401 / 429 /
other). This is the task that makes the wrong-role and authenticated-redirect behavior in
`ProtectedRoute` finally verifiable end to end.

**Acceptance criteria:**

- [x] Email and password fields, validated per the spec's `loginSchema` (no email-format check,
      matching the backend's own looser login validation).
- [x] 401 shows "Invalid email or password."; 429 shows "Too many attempts. Try again in a few
      minutes."; anything else shows "Something went wrong. Try again." — mapped from
      `ApiError.status`/`.code`, never from `.message`.
- [x] Successful login redirects to the caller's own dashboard (see Deviation).

**Verification:**

- [x] `pnpm --filter web run build`, `lint`, `format:check` all pass.
- [x] Manual, real browser via Playwright driving the installed Chrome (typed input, real click,
      not just DOM dumps) — registered a `role: 'user'` account (`user@example.com`) directly
      against the API first, since the registration UI doesn't exist yet:
      - Wrong password → alert reads "Invalid email or password.", stayed on `/login`.
      - Admin login (`admin@example.com` / `replace-me`) → landed on `/admin`.
      - `user` login → landed on `/dashboard`.
      - Logged in as `user`, navigating to `/admin` directly → redirected back to `/dashboard`.
        Logged in as `admin`, navigating to `/dashboard` → redirected back to `/admin`.
      - Reload while logged in as `user` → stayed on `/dashboard`, no bounce to `/login`.

**Dependencies:** T3.

**Files:** `apps/web/src/pages/LoginPage.tsx`

**Scope:** M

### Checkpoint B — auth flow

- [x] All web gates pass.
- [x] Spec success criteria 2–7 all hold (see `docs/specs/0006-login-screen.md`).
- [ ] Review before polishing the dashboard content.

---

## Phase 4: Dashboard content and logout

### Task 5: Dashboard/admin content and logout — DONE

**Description:** Replace the two static placeholders with the spec's real content: email, role,
and a "Log out" button wired to `useAuth().logout()`, matching the spec's code-style example.

**Acceptance criteria:**

- [x] `DashboardPage` and `AdminPage` show `session.email` and `session.role`.
- [x] "Log out" calls `logout()` then navigates to `/login`.
- [x] After logout, reloading the browser does not restore the session (cookie is gone
      server-side).

**Verification:**

- [x] `pnpm --filter web run build`, `lint`, `format:check` all pass.
- [x] Manual, Playwright driving real Chrome: logged in as `user@example.com`, dashboard showed
      "Signed in as user@example.com (user)", cookie jar held `sid`. Clicked "Log out" →
      redirected to `/login`, cookie jar empty.
- [x] Manual: reloaded after logout — stayed on `/login`, not silently re-authenticated.

**Dependencies:** T4.

**Files:** `apps/web/src/pages/DashboardPage.tsx`, `apps/web/src/pages/AdminPage.tsx`

**Scope:** S

### Checkpoint C — complete

- [x] All web gates pass.
- [x] All eight spec success criteria hold.
- [x] No session data or CSRF token appears in `localStorage`/`sessionStorage` — checked via
      Playwright's `page.evaluate()` after an authenticated login: both empty.

---

## Risks and mitigations

| Risk                                                                 | Impact | Mitigation                                                                                   |
| ---------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------ |
| No `role: 'user'` account exists to test the non-admin path            | Medium | Register one directly against the API (`POST /login`'s sibling `/register`) before Task 4's manual checks — the registration UI is out of scope, not the account itself. |
| Pinning the Vite port to 3000 collides with something else already running there | Low    | `strictPort: true` fails loudly instead of silently binding elsewhere and breaking CORS; surfaced early in Task 1's verification. |
| `ProtectedRoute`'s loading state never gets a manual look because local requests are too fast to see | Low    | Task 3's verification explicitly calls out throttling the network to observe it. |
| CSRF token or session accidentally leaks into browser storage via a copy-paste from another project's pattern | Medium | Explicit acceptance criterion in T2 and a DevTools check in the final checkpoint. |

## Open questions

None blocking. Carried from the spec: whether to widen `CORS_ORIGINS` to `5173` instead of
pinning the dev port to `3000`, if the pinned port turns out to be unwelcome later.
