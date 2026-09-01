# Todo: Hotel setup on the dashboard (spec 0014)

Full context and architecture decisions live in `tasks/plan.md`. This file is the checklist
`/build` and similar tooling track against.

## Phase 1: Returning-user path

- [ ] Task 1: `RoleLandingPage` body prop + `useMyHotel` + wire the "has a hotel" branch

  **Description:** Add an optional body/description slot to `RoleLandingPage` (default: nothing
  rendered, so `AdminPage` is unaffected). Add `useMyHotel(enabled)` to a new `lib/hotel-api.ts`,
  calling `GET /hotels/me`. Update `DashboardPage` to read `session.hotelId` from `useAuth()`: when
  it is non-null, fetch the hotel and render `RoleLandingPage` with `title` = hotel name and body =
  the new "Under construction" i18n string, showing `LoadingScreen` while the fetch is in flight.

  **Acceptance criteria:**
  - [ ] `RoleLandingPage` accepts an optional body prop; `AdminPage.tsx` (which passes only `title`)
        renders identically to before
  - [ ] With `session.hotelId` set, `DashboardPage` shows a loading state, then the placeholder
        titled with the fetched hotel's name and "Under construction" body
  - [ ] New i18n keys added to `en.json` (e.g. `dashboard.placeholder.underConstruction`), no
        hardcoded strings

  **Verification:**
  - [ ] `pnpm --filter web run test` — new/updated tests in `tests/pages/DashboardPage.test.tsx`
        cover the hotel-exists path (loading → resolved title/body) via an MSW handler for
        `GET /hotels/me`
  - [ ] `pnpm --filter web run {lint,typecheck,format:check}` pass
  - [ ] Manual check: `pnpm --filter web run dev`, log in as a seeded user-role account that already
        owns a hotel, confirm `/dashboard` shows that hotel's name as the title

  **Dependencies:** None

  **Files likely touched:**
  - `apps/web/src/lib/hotel-api.ts` (new)
  - `apps/web/src/components/RoleLandingPage.tsx`
  - `apps/web/src/pages/DashboardPage.tsx`
  - `apps/web/src/i18n/locales/en.json`
  - `apps/web/tests/msw/handlers.ts`
  - `apps/web/tests/pages/DashboardPage.test.tsx` (new)

  **Estimated scope:** Medium (5 files)

### Checkpoint: Phase 1
- [ ] `pnpm --filter web run {lint,typecheck,format:check,test}` passes
- [ ] A seeded `user`-role account with a hotel sees the placeholder titled with that hotel's name,
      body "Under construction", when visiting `/dashboard`
- [ ] `AdminPage.tsx` renders unchanged (still title-only, no body)
- [ ] Review with human before proceeding

## Phase 2: First-login path

- [ ] Task 2: `CreateHotelForm` + `useCreateMyHotel` + wire the "no hotel" branch

  **Description:** Add `useCreateMyHotel(csrfToken)` to `lib/hotel-api.ts` — `POST /hotels` with
  `{ name }`, `onSuccess` merges `hotelId` into the cached `['session']` query via `setQueryData`
  (never `invalidateQueries` — see `tasks/plan.md`). Add `CreateHotelForm.tsx`: a single `name`
  field via `AuthFormField` + zod (`min(1)`, `max(256)`, trimmed), reusing the validation/error
  pattern from `HotelFormDialog.tsx`'s `HotelForm` minus `ownerId`. Wire it into `DashboardPage`:
  when `session.hotelId` is null, render the form instead of the loading/placeholder branch from
  Task 1; on successful create, the component re-renders into the placeholder with no navigation.

  **Acceptance criteria:**
  - [ ] With `session.hotelId === null`, `DashboardPage` renders only the form — no placeholder, no
        `GET /hotels/me` request
  - [ ] Submitting an empty name is blocked client-side (no network call); submitting a valid name
        calls `POST /hotels` with `{ name }`
  - [ ] On success, the same page transitions to the placeholder (title = the name just submitted)
        without a reload or route change
  - [ ] On failure (e.g. `ERR_HOTEL_ALREADY_OWNED`), an inline error shows and the form stays usable
  - [ ] New i18n keys added for the form's label/validation/errors, no hardcoded strings

  **Verification:**
  - [ ] `pnpm --filter web run test` — new `tests/components/CreateHotelForm.test.tsx` plus the
        no-hotel branch added to `tests/pages/DashboardPage.test.tsx`; MSW handler for
        `POST /hotels` (success and `ERR_HOTEL_ALREADY_OWNED` cases)
  - [ ] `pnpm --filter web run {lint,typecheck,format:check,build}` pass
  - [ ] Manual check: `pnpm --filter web run dev`, register a brand-new account, confirm `/dashboard`
        shows the form, submitting a name lands on the placeholder titled with that name

  **Dependencies:** Task 1 (shares `DashboardPage`'s branching structure and `hotel-api.ts`)

  **Files likely touched:**
  - `apps/web/src/lib/hotel-api.ts`
  - `apps/web/src/components/CreateHotelForm.tsx` (new)
  - `apps/web/src/pages/DashboardPage.tsx`
  - `apps/web/src/i18n/locales/en.json`
  - `apps/web/tests/msw/handlers.ts`
  - `apps/web/tests/components/CreateHotelForm.test.tsx` (new)
  - `apps/web/tests/pages/DashboardPage.test.tsx`

  **Estimated scope:** Medium (5 files)

### Checkpoint: Complete
- [ ] `pnpm --filter web run {lint,typecheck,format:check,test,build}` passes
- [ ] A seeded `user`-role account with no hotel sees the one-field form, submits a name, and lands
      on the placeholder with that name as the title — no reload, no second login
- [ ] Every success criterion in `docs/specs/0014-hotel-setup-dashboard.md` is met
- [ ] Ready for the human to review the branch
