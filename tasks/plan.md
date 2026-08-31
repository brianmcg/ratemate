# Plan: registration UI

Spec: `docs/specs/0010-registration-ui.md`. Branch: `feat/registration-ui`.

Tasks are ordered by dependency: session plumbing → i18n copy → the screen → routing → tests,
with lint/typecheck/test as the checkpoint after each.

## Task 1: add `register()` to `AuthProvider`

- Edit `apps/web/src/lib/auth-context.tsx`: add a `registerMutation` (mirrors `loginMutation`,
  posts to `/auth/register`, `onSuccess` writes `sessionKey` the same way) and a `register(email,
  name, password)` async function that calls it and rethrows `ApiError` on failure.
- Add `register` to `AuthContextValue` and the provider's context value.
- **Acceptance:** `pnpm --filter web run typecheck` passes.

## Task 2: add `register.*` i18n keys

- Edit `apps/web/src/i18n/locales/en.json`: add a `register` object alongside `login`, with
  `title`, `nameLabel`, `emailLabel`, `passwordLabel`, `confirmPasswordLabel`, `submit`,
  `submitting`, `createAccountLink`, `validation.{nameRequired,emailRequired,passwordTooShort,
  confirmPasswordRequired,passwordsDontMatch}`, and `errors.{invalidRequest,emailTaken,
  tooManyAttempts,generic}` — matching `login`'s existing key shape.
- Add one key to `login` itself for the new link text (e.g. `login.createAccountPrompt`).
- **Acceptance:** `pnpm --filter web run build` passes (a missing key would still build, since
  i18next doesn't fail the build on it — this acceptance is really "valid JSON, no duplicate
  keys," confirmed by Task 3/4 actually rendering every key).

## Task 3: build `RegisterPage.tsx`

- New file `apps/web/src/pages/RegisterPage.tsx`, structured like `LoginPage.tsx`: `useAuth()`,
  the loading/authenticated-redirect guard at the top, a `useMemo`-built zod schema from
  `makeRegisterSchema(t)` per the spec's Screens section (name/email/password/confirmPassword,
  with the `.refine()` password-match check), `react-hook-form` wiring, and an
  `errorMessageFor(error, t)` covering 400/409/429/other per the spec's table.
- On submit, call `auth.register(values.email, values.name, values.password)` — never spread
  `values` into the payload, so `confirmPassword` cannot reach the API even if the schema grows a
  field later.
- **Acceptance:** `pnpm --filter web run typecheck` passes. Manual check in the dev server: the
  form renders all four fields with labels, and a mismatched confirm-password shows an inline
  error with no network request (visible in the browser devtools Network tab).

## Task 4: wire up routing and the login-page link

- Edit `apps/web/src/AppRoutes.tsx`: add a `/register` route rendering `RegisterPage`, unguarded
  (same as `/login`).
- Edit `apps/web/src/pages/LoginPage.tsx`: add a "Create an account" link to `/register` below
  the form (`react-router`'s `Link`), using the new `login.createAccountPrompt` key.
- **Acceptance:** `pnpm --filter web run typecheck` passes. Manual check: `/login` shows the
  link; clicking it navigates to `/register`; navigating to `/register` while logged in redirects
  to the caller's dashboard (same as `/login` already does).

## Task 5: `RegisterPage` component tests

- New file `apps/web/tests/pages/RegisterPage.test.tsx`, mirroring
  `apps/web/tests/pages/LoginPage.test.tsx`'s shape: a `renderRegisterPage()` helper, a
  `submitRegister()` helper that fills all four fields, and one `it` per row of the spec's
  error-mapping table (400, 409, 429, 500) using MSW to mock `POST /v1/auth/register`.
- Add one more `it`: mismatched password/confirm-password shows the inline error and issues no
  request (assert via a MSW handler that fails the test if hit, e.g. `server.use(http.post(...,
  () => { throw new Error('should not be called') }))`).
- **Acceptance:** `pnpm --filter web run test` passes, including the five new cases.

## Checkpoint: full gate

- `pnpm --filter web run {lint,typecheck,format:check,test,build}` all pass.
- Manual sanity check end to end in the dev server (`apps/api` running too): register a new
  account, confirm it lands on `/dashboard` signed in, confirm `GET /v1/users` (as admin) shows
  the new account with the entered name.

## Task 6: move this plan

- On completion, move this file to `docs/plans/0010-registration-ui.md` and update
  `docs/specs/0010-registration-ui.md`'s Status line to `implemented; landed on
  \`feat/registration-ui\` <date>. Its plan is archived under \`docs/plans/\`.` — matching
  `0009`'s pattern.
