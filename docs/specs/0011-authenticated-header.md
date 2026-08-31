# Spec: Authenticated header

**Status:** implemented; landed on `feat/authenticated-header` 2026-08-31. Its plan is archived
under `docs/plans/`.
**Source:** confirmed intent via `interview-me`, 2026-08-31.
**Conventions:** `CLAUDE.md` (root, `apps/api/`, `apps/web/`) governs. This spec adds to it and
MUST NOT contradict it.

## Objective

Every authenticated page today builds its own identity display and logout button:
`RoleLandingPage` (shared by `DashboardPage`/`AdminPage`) renders "Signed in as {email} ({role})"
and a logout `Button` inline in its card. There is no shared chrome — a future authenticated page
would have to copy that block rather than get it for free.

This spec adds a header shown on every authenticated page: "RateMate" on the left, the signed-in
user's name on the right. Clicking the name opens a dropdown whose only item is "Log out". The
old inline identity text and logout button are removed from `RoleLandingPage`.

The `Session` shape carries no `name` today — only `id`, `email`, `role`, `hotelId`, `csrfToken`
(`packages/schemas/src/session.ts`). `users.name` has existed since `0009-user-name`, but that
spec deliberately kept it out of `packages/schemas`/`apps/web` ("name is not a shared cross-app
type today, unlike `Role`/`Session`"). This spec is what makes it one.

**Success looks like:** signing in and landing on `/dashboard` or `/admin` shows "RateMate" at the
left of a header and the user's name at the right; clicking the name opens a menu with one item,
"Log out", which ends the session and returns to `/login`.

## Scope

In: adding `name` to `sessionResponseSchema` (`packages/schemas`) and threading it through
`/auth/me`, `/login`, and `/register` responses (`apps/api`); a `Header` component and a
three-layer route structure (`RequireAuth`, `AppShell`, `RequireRole`) that replaces
`ProtectedRoute` and renders `Header` above every authenticated route (`apps/web`); removing the
inline "signed in as" text and logout button from `RoleLandingPage`; the shadcn `dropdown-menu`
primitive, not yet in this project.

Out: any header on `/login` or `/register` (no session to show); navigation links (only one
destination per role exists today); an avatar or profile picture; any dropdown item beyond "Log
out"; any self-service editing of `name`; any DB or migration change (`users.name` already exists
and is `NOT NULL`, per `0009`).

## Session shape

`packages/schemas/src/session.ts`'s `sessionResponseSchema` gains one field, ordered to match
`users`' own column order (`id`, `email`, `name`, ..., `role`, `hotelId`):

| Field        | Before   | After    |
| ------------ | -------- | -------- |
| `id`         | uuid     | uuid     |
| `email`      | string   | string   |
| `name`       | —        | `string` (new) |
| `role`       | enum     | enum     |
| `hotelId`    | uuid\|null | uuid\|null |
| `csrfToken`  | string   | string   |

`registerUser`/`authenticateUser` (`apps/api/src/routes/auth/auth.service.ts`) already return the
full `users` row — `User`, which has carried `name` since `0009` — so `toSessionResponse` in
`auth.routes.ts` only needs one more field in its field-by-field map. `GET /auth/me` is the one
path that doesn't go through a full-row `User`: `authenticate()` (`apps/api/src/utils/auth.ts`)
selects an explicit column list into `AuthenticatedUser`, so both that type and the select gain
`name`.

## Tech stack

One new primitive: shadcn's `dropdown-menu`, added via
`pnpm dlx shadcn@latest add dropdown-menu` from `apps/web`, matching `components.json`'s
`base-nova` style — it's `@base-ui/react`-backed, same as the existing `Button`, not Radix. No
other new dependency.

## Commands

`packages/schemas` changes first, then rebuilt before the consumers pick it up (its `CLAUDE.md`:
consumed as compiled `dist/`, not raw source):

```
pnpm --filter schemas run build
pnpm --filter api run {dev,build,lint,typecheck,format:check,test}
pnpm --filter web run {dev,build,lint,typecheck,format:check,test}
```

A root `pnpm dev` already runs `packages/schemas`' own `tsc --watch` alongside both apps, so this
matters only for a one-off `build`/`typecheck` outside `dev`.

## Project structure

```text
packages/schemas/src/session.ts              CHANGED  sessionResponseSchema gains name
apps/api/src/utils/auth.ts                    CHANGED  AuthenticatedUser gains name; authenticate()'s select gains users.name
apps/api/src/routes/auth/auth.routes.ts       CHANGED  toSessionResponse maps name
apps/api/tests/routes/auth/auth.test.ts       CHANGED  assert name on register/login/me responses
apps/web/src/components/ui/dropdown-menu.tsx  NEW      shadcn-generated
apps/web/src/components/Header.tsx            NEW      "RateMate" + name + logout dropdown
apps/web/src/components/RequireAuth.tsx       NEW      layout route: loading/unauthenticated check, else <Outlet/>
apps/web/src/components/AppShell.tsx          NEW      layout route: <Header/> + <Outlet/>
apps/web/src/components/RequireRole.tsx       NEW      role check only; dashboardPathForRole moves here
apps/web/src/components/ProtectedRoute.tsx    DELETED  replaced by the three components above
apps/web/src/components/RoleLandingPage.tsx   CHANGED  drop the signed-in-as text and logout button
apps/web/src/AppRoutes.tsx                    CHANGED  nest /dashboard, /admin under RequireAuth > AppShell
apps/web/src/i18n/locales/en.json             CHANGED  common.appName added; roleLanding.signedInAs removed
apps/web/tests/components/RoleLandingPage.test.tsx CHANGED  drop the signed-in-as assertions
apps/web/tests/components/Header.test.tsx     NEW      name display, dropdown, logout
apps/web/tests/components/RequireAuth.test.tsx NEW     loading/unauthenticated/authenticated
apps/web/tests/components/RequireRole.test.tsx NEW     right role, wrong role, redirect target
apps/web/e2e/login.spec.ts                    CHANGED  "signed in as" assertion removed; logout opens the menu first
```

## Routing

`AppRoutes.tsx`'s `Routes` gains two nesting levels around the two protected paths. `RootRedirect`,
`/login`, and `/register` are unchanged and sit outside both:

```tsx
<Routes>
  <Route path="/" element={<RootRedirect />} />
  <Route path="/login" element={<LoginPage />} />
  <Route path="/register" element={<RegisterPage />} />
  <Route element={<RequireAuth />}>
    <Route element={<AppShell />}>
      <Route
        path="/dashboard"
        element={
          <RequireRole role="user">
            <DashboardPage />
          </RequireRole>
        }
      />
      <Route
        path="/admin"
        element={
          <RequireRole role="admin">
            <AdminPage />
          </RequireRole>
        }
      />
    </Route>
  </Route>
</Routes>
```

Each layer answers exactly one question, so none re-derives a check another layer already made:

```tsx
// RequireAuth.tsx — is anyone logged in?
function RequireAuth() {
  const auth = useAuth();
  if (auth.status === 'loading') return <LoadingScreen />;
  if (auth.status === 'unauthenticated') return <Navigate to="/login" replace />;
  return <Outlet />;
}
```

```tsx
// AppShell.tsx — what does a logged-in page look like?
function AppShell() {
  return (
    <>
      <Header />
      <Outlet />
    </>
  );
}
```

```tsx
// RequireRole.tsx — is this session allowed on this route?
// Only ever mounted inside RequireAuth, which guarantees `authenticated` first.
function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const auth = useAuth();
  if (auth.status !== 'authenticated') return null;
  if (auth.session.role !== role) {
    return <Navigate to={dashboardPathForRole(auth.session.role)} replace />;
  }
  return children;
}

function dashboardPathForRole(role: Role): string {
  return role === 'admin' ? '/admin' : '/dashboard';
}
```

`dashboardPathForRole` moves from `ProtectedRoute.tsx` to `RequireRole.tsx` — `RootRedirect` in
`AppRoutes.tsx` keeps importing it from there, same export shape as today.

## Header

`Header` reads the session itself rather than taking it as a prop — it is only ever mounted inside
`AppShell`, which is only ever mounted inside `RequireAuth`:

```tsx
function Header() {
  const auth = useAuth();
  const navigate = useNavigate();

  // Unreachable outside AppShell, which RequireAuth already guarantees authenticated.
  if (auth.status !== 'authenticated') return null;

  const handleLogout = async () => {
    await auth.logout();
    void navigate('/login');
  };

  return (
    <header className="flex items-center justify-between border-b px-4 py-3">
      <span className="font-semibold">
        <Translate i18nKey="common.appName" />
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost">{auth.session.name}</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => void handleLogout()}>
            <Translate i18nKey="common.logOut" />
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}
```

Reuses `common.logOut` (already in `en.json`) rather than a new key. Adds one: `common.appName`,
"RateMate" — kept in `i18n`, not hardcoded, for the same reason `common.roles.*` is keyed despite
being fixed vocabulary (`0007-i18n.md`'s convention).

## `RoleLandingPage` after this change

Drops `useAuth`, `useNavigate`, `useTranslation`, `roleLabelKey`, `Button`, and `CardContent` —
none of it is needed once identity and logout move to `Header`. What remains is title only:

```tsx
function RoleLandingPage({ title }: RoleLandingPageProps) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>{title}</CardTitle>
        </CardHeader>
      </Card>
    </div>
  );
}
```

It stays a placeholder — real dashboard/admin content is future work, unaffected by this spec.

## Code style

Matches `apps/web/CLAUDE.md`: components under `src/components/`, `@/*` imports, `cn()` for class
merging where needed. `Header`, `RequireAuth`, `AppShell`, `RequireRole` follow `ProtectedRoute.tsx`
and `RoleLandingPage.tsx`'s existing shape — a short top-of-function comment only where an
invariant isn't obvious from the code (e.g. "unreachable outside X"), no prop-drilling of the
session where `useAuth()` already gives a component what it needs.

## Testing strategy

Unit/component tests (Vitest + Testing Library, mirroring `src/` under `tests/`, per
`apps/web/CLAUDE.md`):

- **`Header.test.tsx`**: renders "RateMate" and the session's `name`; clicking the name opens a
  menu containing exactly one item, "Log out"; clicking it calls the logout mutation and navigates
  to `/login`.
- **`RequireAuth.test.tsx`**: `loading` renders `LoadingScreen`; `unauthenticated` redirects to
  `/login`; `authenticated` renders its `Outlet` children.
- **`RequireRole.test.tsx`**: matching role renders `children`; mismatched role redirects to
  `dashboardPathForRole` of the *actual* role (a `user` hitting an `admin`-only route lands on
  `/dashboard`, not `/login`).
- **`RoleLandingPage.test.tsx`**: drop the two "signed in as ... (role)" assertions — that display
  no longer exists here. Keep or move a title-renders assertion if one remains meaningful once the
  card has no other content.
- **`auth.test.ts`** (`apps/api`): `POST /register`, `POST /login`, and `GET /me` each include
  `name` in their response body.

`e2e/login.spec.ts` needs two updates strictly because this spec changes what it asserts on,
not new coverage: the `Signed in as {email}` text assertion no longer matches anything (identity
now shows as a name, not an email, and lives in the header) — replace it with an assertion that
the header shows the registered account's name; and the "Log out" click needs to open the header's
dropdown first, since that button is no longer directly on the page. Both `e2e/login.spec.ts` test
cases already register via `POST /v1/auth/register` with no `name` field — that call has 400'd
against `registerBodySchema` since `0009` landed, independent of this spec. Fixing it is in scope
here only incidentally, because the same edit already touches this file's register payload; it is
not this spec's objective.

## Boundaries

**Always:** keep `Header` reading the session via `useAuth()`, not a prop, so it stays mountable
anywhere under `RequireAuth` with no wiring; keep `RequireAuth`/`AppShell`/`RequireRole` each
answering exactly one question, per the Routing section above.

**Ask first:** any change to `login`'s or `register`'s request shape; adding a dependency beyond
the one shadcn primitive named above.

**Never:** put an auth or role redirect inside `AppShell` — it is layout only; add a second
dropdown item; show a header on `/login` or `/register`; carry `name` in the session cookie
(unchanged rule from `apps/api/CLAUDE.md`'s "When touching authentication" — role, hotel, and now
name are read from the database on every request, never carried client-side beyond the session
response itself).

## Success criteria

1. `pnpm --filter schemas run build` then `pnpm --filter api run {lint,typecheck,format:check,test,build}`
   and `pnpm --filter web run {lint,typecheck,format:check,test,build}` all pass.
2. `POST /v1/auth/register`, `POST /v1/auth/login`, and `GET /v1/auth/me` each include `name` in
   their response body.
3. `/dashboard` and `/admin` render a header showing "RateMate" on the left and the signed-in
   user's name on the right.
4. Clicking the name opens a menu with exactly one item, "Log out"; choosing it ends the session
   and navigates to `/login`.
5. A `user` session visiting `/admin` is still redirected to `/dashboard` (and vice versa for an
   `admin` visiting `/dashboard` — unchanged behavior, now via `RequireRole`).
6. An anonymous visitor to `/dashboard` or `/admin` is still redirected to `/login` (now via
   `RequireAuth`).
7. `RoleLandingPage` no longer renders "Signed in as ..." text or its own logout button anywhere.
8. `/login` and `/register` render no header.

## Open questions

None blocking.
