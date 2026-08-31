# Plan: authenticated header

Spec: `docs/specs/0011-authenticated-header.md`. Branch: `feat/authenticated-header`.

Tasks are ordered by dependency: session shape (`packages/schemas`) → `apps/api` surfacing it →
`apps/web` consuming it (primitive → header → routing → cleanup) → tests, with
lint/typecheck/test as the checkpoint after each.

## Task 1: add `name` to `sessionResponseSchema`

- Edit `packages/schemas/src/session.ts`: add `name: Type.String()` to the object, ordered after
  `email` (matching `users`' own column order).
- **Acceptance:** `pnpm --filter schemas run build` passes.

## Task 2: surface `name` in `apps/api`'s session responses

- Edit `apps/api/src/utils/auth.ts`: add `name: string` to `AuthenticatedUser`; add `name:
  users.name` to `authenticate()`'s select list.
- Edit `apps/api/src/routes/auth/auth.routes.ts`: add `name: user.name` to `toSessionResponse`.
  `registerUser`/`authenticateUser` already return the full `User` row, so nothing else in
  `auth.service.ts` changes.
- **Acceptance:** `pnpm --filter api run typecheck` passes.

## Task 3: update `apps/api` auth tests

- Edit `apps/api/tests/routes/auth/auth.test.ts`: assert `name` is present and correct in the
  response bodies of `POST /register`, `POST /login`, and `GET /me`.
- **Acceptance:** `pnpm --filter api run test` passes.

## Task 4: add the shadcn `dropdown-menu` primitive

- From `apps/web`: `pnpm dlx shadcn@latest add dropdown-menu`.
- **Acceptance:** `apps/web/src/components/ui/dropdown-menu.tsx` exists; `pnpm --filter web run
  typecheck` passes.

## Task 5: add the `common.appName` i18n key

- Edit `apps/web/src/i18n/locales/en.json`: add `"appName": "RateMate"` under `common`, alongside
  `logOut`.
- **Acceptance:** `pnpm --filter web run build` passes (valid JSON, no duplicate keys — the key
  actually rendering is confirmed by Task 9).

## Task 6: build `Header.tsx`

- New file `apps/web/src/components/Header.tsx`, per the spec's Header section: reads `useAuth()`
  directly (unreachable-if-unauthenticated guard, matching `RoleLandingPage`'s existing pattern);
  renders `common.appName` on the left; a `DropdownMenu` on the right whose trigger shows
  `auth.session.name` and whose only item is `common.logOut`, calling `auth.logout()` then
  navigating to `/login`.
- **Acceptance:** `pnpm --filter web run typecheck` passes. Not yet mounted anywhere — rendering
  is checked once Task 7 wires it in.

## Task 7: replace `ProtectedRoute` with `RequireAuth` / `AppShell` / `RequireRole`

- New file `apps/web/src/components/RequireAuth.tsx`: `loading` → `LoadingScreen`;
  `unauthenticated` → `<Navigate to="/login" replace />`; else `<Outlet />`.
- New file `apps/web/src/components/AppShell.tsx`: renders `<Header />` then `<Outlet />`. No
  auth logic — pure layout.
- New file `apps/web/src/components/RequireRole.tsx`: takes `role`/`children`; assumes
  authenticated (only ever mounted inside `RequireAuth`); redirects to `dashboardPathForRole` of
  the actual role on a mismatch, else renders `children`. `dashboardPathForRole` moves here from
  `ProtectedRoute.tsx`.
- Delete `apps/web/src/components/ProtectedRoute.tsx`.
- Edit `apps/web/src/AppRoutes.tsx`: nest `/dashboard` and `/admin` under `<RequireAuth>` >
  `<AppShell>`, each route's element becoming `<RequireRole role="...">`; `RootRedirect` keeps
  importing `dashboardPathForRole` from its new location.
- **Acceptance:** `pnpm --filter web run typecheck` passes. Manual check in the dev server: log
  in as a `user`, `/dashboard` shows "RateMate" + the account's name in the header; log in as
  `admin`, same on `/admin`; a `user` session visiting `/admin` still redirects to `/dashboard`
  (and vice versa); an anonymous visit to `/dashboard` still redirects to `/login`.

## Task 8: simplify `RoleLandingPage`

- Edit `apps/web/src/components/RoleLandingPage.tsx`: remove the "Signed in as ..." paragraph and
  the logout `Button`, and the now-unused `useAuth`, `useNavigate`, `useTranslation`,
  `roleLabelKey`, `Button`, `CardContent` imports. `CardHeader`/`CardTitle` are all that remain.
- Edit `apps/web/src/i18n/locales/en.json`: remove `roleLanding.signedInAs` (no longer
  referenced).
- **Acceptance:** `pnpm --filter web run {lint,typecheck}` pass (oxlint catches an unused
  import).

## Task 9: component tests

- New `apps/web/tests/components/Header.test.tsx`: renders "RateMate" and the session's `name`;
  opening the dropdown shows exactly one item, "Log out"; clicking it calls the logout mutation
  and navigates to `/login`.
- New `apps/web/tests/components/RequireAuth.test.tsx`: `loading` renders `LoadingScreen`;
  `unauthenticated` redirects to `/login`; `authenticated` renders its nested route.
- New `apps/web/tests/components/RequireRole.test.tsx`: matching role renders `children`;
  mismatched role redirects to the *actual* role's dashboard path (not `/login`).
- Edit `apps/web/tests/components/RoleLandingPage.test.tsx`: drop the two "Signed in as ... (role)"
  assertions.
- **Acceptance:** `pnpm --filter web run test` passes.

## Task 10: update `e2e/login.spec.ts`

- Add `name` to both tests' `POST /v1/auth/register` payloads — these calls 400 against
  `registerBodySchema` since `0009-user-name` landed, independent of this spec, but this is the
  file this spec already needs to touch for the next two changes.
- Replace the `Signed in as ${email}` assertion with one that the header shows the registered
  account's `name`.
- Update the logout step: open the header's dropdown (click the name) before clicking "Log out".
- **Acceptance:** not run as part of the standard gate (Playwright browsers aren't installed by
  default — `apps/web/CLAUDE.md`). Run manually once via `pnpm exec playwright install` (if not
  already done) then `pnpm --filter web run test:e2e` against a running `apps/api`.

## Checkpoint: full gate

- `pnpm --filter schemas run build`, then `pnpm --filter api run
  {lint,typecheck,format:check,test,build}` and `pnpm --filter web run
  {lint,typecheck,format:check,test,build}` all pass.
- Manual sanity check end to end in the dev server (`apps/api` running too): log in, see the
  header on `/dashboard`, open the dropdown, log out, land back on `/login`; confirm `/login` and
  `/register` render no header.

## Task 11: move this plan

- On completion, move this file to `docs/plans/0011-authenticated-header.md` and update
  `docs/specs/0011-authenticated-header.md`'s Status line to `implemented; landed on
  \`feat/authenticated-header\` <date>. Its plan is archived under \`docs/plans/\`.` — matching
  `0010`'s pattern.
