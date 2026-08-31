# Spec: Login screen

**Status:** implemented; landed on `feat/login-screen` 2026-08-31. Its plan is archived under
`docs/plans/`.
**Source:** confirmed intent via `interview-me`, 2026-08-31.
**Conventions:** `CLAUDE.md` (root and `apps/web/`) governs. This spec adds to it and MUST NOT
contradict it.

## Objective

`apps/web` is currently one screen: `App.tsx` renders a single `<Button>`. `apps/api` already
has a complete session-based auth surface from spec `0001-auth-and-tenancy` — register, login,
logout, `/me`, `httpOnly` cookie sessions, CSRF tokens, and a `role` of `admin` or `user` on
every account. Nothing on the frontend uses any of it yet.

This spec wires the frontend to that existing backend: a login form, and a landing route per
role so an admin and a regular user see different screens after signing in.

**Success looks like:** a user opens the app logged out, sees a login form, signs in, and lands
on a screen that says "you are `<email>`, role `<role>`" at a route that differs by role. A
page reload keeps them there. Logout returns them to the login form.

## Scope

In: the login screen, `GET /me` on load to restore a session, two placeholder role-scoped
landing pages, a logout control, React Router, and the client-side session state those routes
share.

Out: a registration screen (the next spec), forgot-password (no backend endpoint exists for it
at all), and real dashboard content beyond "you are logged in as X".

The original scope excluded any frontend test framework, by explicit decision in the
`interview-me` session that produced this spec — `apps/web` had zero test infrastructure at the
time (no Vitest, no test script, no test files). That decision was revisited during
implementation: manual verification alone couldn't adequately cover the login form's
client-side error-mapping branches (see Testing strategy below), so Vitest, React Testing
Library, MSW, and Playwright were added as part of this spec's implementation rather than
deferred to a separate effort.

## Backend contract (unchanged, for reference)

From `apps/api/src/routes/auth/`, unchanged by this spec:

| Method | Path      | Auth              | Response                                                     |
| ------ | --------- | ----------------- | -------------------------------------------------------------- |
| POST   | `/login`  | none               | 200 `{ id, email, role, hotelId, csrfToken }`, sets the cookie |
| GET    | `/me`     | session            | 200, same shape                                                 |
| POST   | `/logout` | session + CSRF     | 204, clears the cookie                                          |

- The session lives in an `httpOnly` cookie the frontend never reads directly.
- `csrfToken` arrives once, in the JSON body of `/login` and `/me`. It MUST be echoed in an
  `X-CSRF-Token` header on `/logout` (and any future mutating call).
- Every error body is `{ statusCode, code, error, message, requestId }`. Per the API's own
  comment on that schema, a client branches on `code`, never on `message` — this spec follows
  that rule client-side too.
- `POST /login` rejects with 401 for both an unknown email and a wrong password (identical
  body, by design — see spec `0001`'s "Login disclosure" test). This spec MUST NOT try to
  distinguish the two in the UI.

## Tech stack

New dependencies, all in `apps/web/package.json`:

| Package               | Purpose                                                          |
| ---------------------- | ----------------------------------------------------------------- |
| `react-router`          | Routes for `/login`, `/dashboard`, `/admin`, plus the role guard. |
| `react-hook-form`       | Login form state and submission handling.                        |
| `zod`                   | Login form validation schema.                                    |
| `@hookform/resolvers`   | Wires the `zod` schema into `react-hook-form`.                    |

Also new: shadcn `Input`, `Label`, `Card`, `Alert`, `Form` primitives, added via the shadcn CLI
per `apps/web/CLAUDE.md` rather than hand-rolled.

## Commands

No new gates. From the repo root: `pnpm --filter web run {dev,build,lint,typecheck,format:check}`.

## Project structure

```text
apps/web/src/lib/api.ts               NEW   fetch wrapper: base URL, credentials, ApiError
apps/web/src/lib/auth-context.tsx     NEW   AuthProvider, useAuth() — session state, /me on mount
apps/web/src/components/ProtectedRoute.tsx  NEW   auth + role guard for a route subtree
apps/web/src/pages/LoginPage.tsx      NEW   the login form
apps/web/src/pages/DashboardPage.tsx  NEW   'user' placeholder landing page
apps/web/src/pages/AdminPage.tsx      NEW   'admin' placeholder landing page
apps/web/src/App.tsx                  CHANGED   BrowserRouter + Routes, wrapped in AuthProvider
apps/web/src/vite-env.d.ts            NEW   types VITE_API_URL on import.meta.env
apps/web/vite.config.ts               CHANGED   dev server pinned to port 3000 (see Dev environment)
apps/web/.env.example                 NEW   VITE_API_URL=http://localhost:8080
apps/web/package.json                 CHANGED   deps above
apps/web/src/components/ui/{input,label,card,alert,form}.tsx  NEW   via shadcn CLI
```

## Routing and the auth guard

Four routes, declared in `App.tsx`:

| Path         | Who sees it                          | Otherwise                                  |
| ------------- | -------------------------------------- | --------------------------------------------- |
| `/login`      | Anyone not authenticated              | Authenticated → redirect to own dashboard.    |
| `/dashboard`  | `role: 'user'`, authenticated          | Unauthenticated → `/login`. `admin` → `/admin`. |
| `/admin`      | `role: 'admin'`, authenticated         | Unauthenticated → `/login`. `user` → `/dashboard`. |
| `/`           | —                                      | Redirect to `/login` or the caller's own dashboard, based on session state. |

`ProtectedRoute` takes a `role` prop and wraps the two dashboard routes. It reads `useAuth()`
and renders `<Navigate>` for the unauthenticated and wrong-role cases in the table above, so the
redirect rule lives in one place rather than being repeated per page.

While the initial `GET /me` is in flight (page just loaded), `ProtectedRoute` and `/login` both
render nothing/a minimal loading state rather than guessing — this avoids a flash of the login
form for an already-authenticated user on reload.

## Session state

`AuthProvider` (`src/lib/auth-context.tsx`) is the single owner of client-side session state:

```ts
type Session = { id: string; email: string; role: 'admin' | 'user'; hotelId: string | null; csrfToken: string };
type AuthState =
  | { status: 'loading' }
  | { status: 'authenticated'; session: Session }
  | { status: 'unauthenticated' };
```

- On mount, calls `GET /me`. 200 → `authenticated`. 401 (or any failure) → `unauthenticated`.
  There is no session to restore in the failure case, so this is not an error state shown to
  the user.
- `login(email, password)` calls `POST /login`, sets `authenticated` on success, and rethrows
  `ApiError` on failure so `LoginPage` renders the message.
- `logout()` calls `POST /logout` with `X-CSRF-Token: session.csrfToken`, then sets
  `unauthenticated` regardless of the response — a session the server already doesn't recognize
  should not leave the UI stuck on a logged-in screen.
- The session, including `csrfToken`, lives only in this in-memory React state. It MUST NOT be
  written to `localStorage` or `sessionStorage` — the cookie is already the durable, `httpOnly`
  copy; a second, script-readable copy would be the exact XSS exposure spec `0001` chose
  `httpOnly` cookies to avoid.

## API client

`src/lib/api.ts` exports a small wrapper, not a generic HTTP library:

- Every call sets `credentials: 'include'` — the cookie is same-registrable-domain but
  cross-port in dev (`localhost:3000` → `localhost:8080`), so it will not be sent otherwise.
- `ApiError extends Error` carries `{ status, code }` from the response body's `statusCode` and
  `code` fields. Callers branch on `.code` (e.g. distinguishing a future rate-limit code), never
  on `.message`.
- Base URL comes from `import.meta.env.VITE_API_URL`.

## Screens

**LoginPage.** `react-hook-form` + `zod`. Two fields:

```ts
const loginSchema = z.object({
  // Matches the backend's own loginBodySchema: maxLength only, no format check — login
  // MUST NOT reject a credential that register would have accepted.
  email: z.string().trim().min(1, 'Email is required').max(256),
  password: z.string().min(1, 'Password is required').max(200),
});
```

On submit: call `login()`. Failure is mapped client-side, never by echoing `message`:

| Condition                | Shown                                          |
| -------------------------- | ------------------------------------------------- |
| `ApiError` with `status: 401` | "Invalid email or password."                    |
| `ApiError` with `status: 429` | "Too many attempts. Try again in a few minutes."|
| anything else               | "Something went wrong. Try again."              |

Success navigates to `/` and lets the root redirect send the user to the correct dashboard,
rather than duplicating the role branch in `LoginPage`.

**DashboardPage / AdminPage.** Placeholder content only: `useAuth()`'s `session.email` and
`session.role`, and a "Log out" button calling `logout()` then navigating to `/login`.

## Dev environment

`apps/api/.env.example` defaults `CORS_ORIGINS=http://localhost:3000`, but Vite's own default
dev port is `5173`. Rather than widen the API's CORS allowlist for a frontend that doesn't run
on 5173 for any other reason, `vite.config.ts` pins `server.port = 3000` (with `strictPort:
true`, so a silent fallback to another port doesn't quietly break CORS again). No API-side
change is needed. Flagged here for review — the alternative (add `5173` to `CORS_ORIGINS`) is
one env-file line if this default is unwelcome.

## Code style

Matches `apps/web/CLAUDE.md`: `cn()` for class merging, `@/*` imports, function components,
no `React` import (automatic JSX runtime).

```tsx
// src/pages/DashboardPage.tsx
import { useAuth } from '@/lib/auth-context';
import { Button } from '@/components/ui/button';

function DashboardPage() {
  const { session, logout } = useAuth();

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-2">
      <p>
        Signed in as {session.email} ({session.role})
      </p>
      <Button variant="outline" onClick={logout}>
        Log out
      </Button>
    </div>
  );
}

export default DashboardPage;
```

## Testing strategy

Vitest + React Testing Library + MSW (unit/component) and Playwright (`e2e/login.spec.ts`), both
added as part of this spec's implementation — see `apps/web/CLAUDE.md`'s "When testing". The
Playwright suite exercises the golden paths from Success criteria end to end: login, session
restore on reload, the role guard in both directions, and logout. It is not wired into CI yet
(needs `apps/api` running plus a browser install as its own step — a deliberate follow-up, not
an oversight). Component tests cover `LoginPage`'s client-side error-mapping table (401 / 429 /
other), which the E2E suite does not otherwise exercise.

## Boundaries

**Always:** `credentials: 'include'` on every API call; echo `csrfToken` in `X-CSRF-Token` on
`/logout`; add shadcn primitives via the CLI, not hand-rolled; run lint/typecheck/format:check
before calling a task done.

**Ask first:** adding any dependency beyond the four listed above; changing the Vite dev port
or `CORS_ORIGINS`; anything touching `apps/api`.

**Never:** persist the session or CSRF token to `localStorage`/`sessionStorage`; branch UI logic
on an API error's `message` string; build registration or forgot-password UI in this pass.

## Success criteria

1. `pnpm --filter web run lint`, `typecheck`, `format:check`, and `build` all pass.
2. Logged out, `/`, `/dashboard`, and `/admin` all land on `/login`.
3. Logging in as the seeded admin (`ADMIN_EMAIL`/`ADMIN_PASSWORD`) redirects to `/admin` and
   shows that email.
4. Logging in as a `role: 'user'` account redirects to `/dashboard`.
5. A wrong password shows "Invalid email or password" inline; the form stays on `/login`.
6. Reloading the browser while logged in returns to the same role's dashboard, not `/login`.
7. A `user` session manually navigating to `/admin` (and an `admin` to `/dashboard`) is
   redirected back to its own dashboard.
8. Logging out returns to `/login`; reloading afterward does not restore the session.

## Open questions

None blocking. One thing flagged for review above: pinning the Vite dev port to `3000` versus
widening `CORS_ORIGINS` to include `5173` (Dev environment).
