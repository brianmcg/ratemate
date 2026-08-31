# Spec: Registration UI

**Status:** implemented; landed on `feat/registration-ui` 2026-08-31. Its plan is archived under
`docs/plans/`.
**Source:** confirmed intent via `interview-me`, 2026-08-31.
**Conventions:** `CLAUDE.md` (root and `apps/web/`) governs. This spec adds to it and MUST NOT
contradict it.

## Objective

`apps/api`'s `POST /v1/auth/register` has taken `email`, `name`, and `password` since spec
`0009-user-name` landed, and creates the account and its session in one call. Spec
`0006-login-screen` built the login screen and its session plumbing but explicitly deferred
registration ("Never: ... build registration ... UI in this pass"). Nothing on the frontend
calls `/register` today — `apps/web` has no way to create an account at all.

This spec wires the frontend to that endpoint: a registration form, reachable from the login
screen, that creates an account and signs the new user in.

**Success looks like:** a visitor on `/login` follows a "create an account" link, fills in name,
email, and password (with a confirmation field), submits, and lands on their dashboard signed
in — the same place a returning user reaches by logging in.

## Scope

In: the registration screen (`RegisterPage`), a `register()` method on `AuthProvider`, the
`/register` route, a link to it from `LoginPage`, and client-side validation (including a
confirm-password check that never reaches the API).

Out: any change to the registration endpoint's behavior (email verification, invite codes,
rate limits — all unchanged from `0001`/`0009`); any `packages/schemas` change (`name` stays
app-local to `apps/web`'s own zod schema, matching how `auth.schema.ts` already keeps it out of
the shared package — see `0009`'s Scope); hotel creation or any onboarding step after
registration (`DashboardPage` is a placeholder today and stays one); profile editing.

## Backend contract (unchanged, for reference)

From `apps/api/src/routes/auth/`, unchanged by this spec:

| Method | Path        | Auth   | Body                          | Response                                                        |
| ------ | ----------- | ------ | ------------------------------ | ----------------------------------------------------------------- |
| POST   | `/register` | none   | `{ email, name, password }`    | 201 `{ id, email, role, hotelId, csrfToken }`, sets the cookie    |

- Same response shape as `/login` (`sessionResponseSchema`) — registering signs the caller in,
  so `AuthProvider` can treat a successful register exactly like a successful login: write the
  session into the query cache, nothing else to reconcile.
- `email`: `format: 'email'`, max 256. `name`: 1–256 chars, rejects blank/whitespace-only
  (`pattern: '\S'`) — the API trims, so the client MUST NOT pre-trim in a way that hides a
  whitespace-only value from the user before submit. `password`: 8–200 chars, no composition
  rule.
- `additionalProperties: false` on the body — a `confirmPassword` field MUST NOT be sent to the
  API; it exists only in the form's local zod schema.
- 409 on a taken email is deliberate disclosure, per `auth.routes.ts`'s own comment ("the rate
  of that disclosure is what is bounded rather than the disclosure itself") — unlike login's
  uniform 401, this spec's UI MUST show a specific message for it, not the login screen's vague
  pattern.
- Rate-limited via `AUTH_RATE_LIMIT_MAX`/`AUTH_RATE_LIMIT_WINDOW`, same allowance family as
  login (409/429/500 all documented on the route).

## Tech stack

No new dependencies. Everything this needs already shipped with `0006-login-screen`:
`react-hook-form`, `zod`, `@hookform/resolvers`, and the shadcn `Card`/`Input`/`Label`/`Alert`/
`Button` primitives (`apps/web/src/components/ui/`).

## Commands

No new gates. From the repo root: `pnpm --filter web run {dev,build,lint,typecheck,format:check,test}`.

## Project structure

```text
apps/web/src/pages/RegisterPage.tsx        NEW      the registration form
apps/web/src/lib/auth-context.tsx          CHANGED  AuthProvider gains register()
apps/web/src/pages/LoginPage.tsx           CHANGED  "create an account" link to /register
apps/web/src/AppRoutes.tsx                 CHANGED  /register route
apps/web/src/i18n/locales/en.json          CHANGED  register.* keys
apps/web/tests/pages/RegisterPage.test.tsx NEW      error-mapping table, mirrors LoginPage.test.tsx
```

## Session state

`AuthProvider` gains one mutation, symmetric with `login`:

```ts
const registerMutation = useMutation({
  mutationFn: (payload: { email: string; name: string; password: string }) =>
    api.post<Session>('/auth/register', payload),
  onSuccess: (registered) => queryClient.setQueryData(sessionKey, registered),
});

const register = async (email: string, name: string, password: string) => {
  await registerMutation.mutateAsync({ email, name, password });
};
```

`register` rethrows `ApiError` on failure, same as `login`, so `RegisterPage` renders the
message rather than `AuthProvider` deciding what to show.

## Routing

One new route in `AppRoutes.tsx`:

| Path        | Who sees it              | Otherwise                                   |
| ----------- | ------------------------- | ---------------------------------------------- |
| `/register` | Anyone not authenticated | Authenticated → redirect to own dashboard.    |

Same guard shape as `/login`: `auth.status === 'authenticated'` renders `<Navigate
to={dashboardPathForRole(...)} replace />` at the top of the component, per `LoginPage`'s
existing pattern — not a new `ProtectedRoute` variant.

## Screens

**RegisterPage.** `react-hook-form` + `zod`, four fields:

```ts
function makeRegisterSchema(t: TFunction) {
  return z
    .object({
      name: z.string().trim().min(1, t('register.validation.nameRequired')).max(256),
      email: z.string().trim().min(1, t('register.validation.emailRequired')).max(256),
      password: z.string().min(8, t('register.validation.passwordTooShort')).max(200),
      confirmPassword: z.string().min(1, t('register.validation.confirmPasswordRequired')),
    })
    .refine((values) => values.password === values.confirmPassword, {
      message: t('register.validation.passwordsDontMatch'),
      path: ['confirmPassword'],
    });
}
```

`confirmPassword` is stripped before the call — the mutation payload is built explicitly as
`{ email, name, password }`, not `...values`, so a fifth field can never leak into the request
body even if the schema changes later.

On submit: call `auth.register(email, name, password)`. Failure is mapped client-side, never by
echoing `message`, extending `LoginPage`'s table with the 409 case this screen also needs:

| Condition                     | Shown                                              |
| ------------------------------ | ----------------------------------------------------- |
| `ApiError` with `status: 400`  | "Check the highlighted fields." (schema errors already show inline per-field; this is the fallback for a 400 the form didn't catch client-side) |
| `ApiError` with `status: 409`  | "That email is already registered."                |
| `ApiError` with `status: 429`  | "Too many attempts. Try again in a few minutes."   |
| anything else                  | "Something went wrong. Try again."                 |

Success navigates to `/` and lets the root redirect send the user to the correct dashboard,
same as `LoginPage`.

**LoginPage.** Gains one line below the form: a "Create an account" link to `/register`.

## Code style

Matches `apps/web/CLAUDE.md` and mirrors `LoginPage.tsx` directly — same `Card`/`Input`/`Label`/
`Alert`/`Button` composition, same `useMemo`-built zod schema keyed on `t`, same
`errors.<field>` inline rendering, same `noValidate` + `void handleSubmit(...)` submit wiring.

## Testing strategy

Component test (`tests/pages/RegisterPage.test.tsx`) mirrors `LoginPage.test.tsx`'s structure:
one `it` per row of the error-mapping table above (400, 409, 429, 500), plus a
passwords-don't-match case asserted client-side with no network call. The existing Playwright
suite (`e2e/login.spec.ts`) is not extended in this pass — a `e2e/register.spec.ts` covering the
golden path (register → land on dashboard → reload keeps the session) is a natural follow-up but
not required for this spec's success criteria, matching `0006`'s own choice not to block on E2E
coverage for every screen.

## Boundaries

**Always:** strip `confirmPassword` before the API call; show the specific "already registered"
message on 409 (this is the one place this app deliberately shows a specific message rather than
a generic one, per the backend's own disclosure decision); reuse `dashboardPathForRole` for the
post-register redirect rather than hardcoding a path.

**Ask first:** any change to `apps/api`'s registration behavior or schema; adding a dependency
beyond what's already installed; a self-service email/name edit flow.

**Never:** send `confirmPassword` (or any field beyond `email`/`name`/`password`) to the API;
persist the session or CSRF token to `localStorage`/`sessionStorage` (same rule as `0006`);
branch UI logic on an error's `message` string; build hotel-creation or onboarding UI in this
pass.

## Success criteria

1. `pnpm --filter web run {lint,typecheck,format:check,test,build}` all pass.
2. `/login` shows a "Create an account" link that navigates to `/register`.
3. Submitting valid name/email/password/confirm-password creates an account, signs the user in,
   and lands on `/dashboard` (a fresh account has `role: 'user'`).
4. A mismatched confirm-password field is refused client-side with no request sent.
5. Registering with an email already in use shows "That email is already registered."; the form
   stays on `/register`.
6. An already-authenticated visitor navigating to `/register` is redirected to their own
   dashboard, same as `/login`'s existing behavior.
7. Reloading the browser right after registering keeps the session (covered by `AuthProvider`'s
   existing `GET /me` restore — no new code path, but worth asserting doesn't regress).

## Open questions

None blocking.
