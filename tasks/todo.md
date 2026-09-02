# Todo: Component structure and export conventions (spec 0015)

Full context and architecture decisions live in `tasks/plan.md`. This file is the checklist
`/build` and similar tooling track against.

## Phase 1: Common components

- [x] Task 1: Promote `AuthFormField`, `LoadingScreen`, `RequireRole`, `ConfirmDeleteDialog` to `components/common/`

  **Description:** Move all four files into a new `apps/web/src/components/common/` directory,
  unchanged in content except: (a) their component's export switches from `export { Foo }` to a
  default export, (b) `RequireRole.tsx`'s `dashboardPathForRole` stays a named export alongside the
  new default export, (c) every import site updates both the path (`@/components/Foo` →
  `@/components/common/Foo`) and the import syntax (`import { Foo }` → `import Foo`). Consumers to
  update: `AppRoutes.tsx` (`RequireRole`, `LoadingScreen`), `RequireAuth.tsx` (`LoadingScreen`),
  `LoginPage.tsx`/`RegisterPage.tsx` (`AuthFormField`, `LoadingScreen`, `RequireRole`),
  `AdminPage.tsx`/`AdminHotelsPage.tsx`/`AdminUsersPage.tsx` (`RequireRole`, via
  `dashboardPathForRole` or the guard component — check both), `components/admin/HotelFormDialog.tsx`
  and `UserFormDialog.tsx` (`AuthFormField`), `components/admin/HotelsSection.tsx` and
  `UsersSection.tsx` (`ConfirmDeleteDialog`).

  **Acceptance criteria:**
  - [x] `components/common/AuthFormField.tsx`, `LoadingScreen.tsx`, `RequireRole.tsx`,
        `ConfirmDeleteDialog.tsx` exist; the old `components/*.tsx` and `components/admin/
        ConfirmDeleteDialog.tsx` paths do not
  - [x] Each file's component is a default export
  - [x] Every consumer imports from the new path with default-import syntax
  - [x] No JSX/props/logic differs from before the move

  **Verification:**
  - [x] `pnpm --filter web run {lint,format:check,test,build}` all pass
  - [x] `grep -rn "components/AuthFormField\|components/LoadingScreen\|components/RequireRole\|admin/ConfirmDeleteDialog" apps/web/src apps/web/tests` returns nothing
  - [x] `grep -rn "import { *\(AuthFormField\|LoadingScreen\|RequireRole\|ConfirmDeleteDialog\)" apps/web/src` returns nothing (no leftover named imports)

  **Dependencies:** None

  **Files likely touched:**
  - `apps/web/src/components/{AuthFormField,LoadingScreen,RequireRole}.tsx` → `apps/web/src/components/common/`
  - `apps/web/src/components/admin/ConfirmDeleteDialog.tsx` → `apps/web/src/components/common/`
  - `apps/web/src/AppRoutes.tsx`, `apps/web/src/components/RequireAuth.tsx`
  - `apps/web/src/pages/{LoginPage,RegisterPage,AdminPage,AdminHotelsPage,AdminUsersPage}.tsx`
  - `apps/web/src/components/admin/{HotelFormDialog,UserFormDialog,HotelsSection,UsersSection}.tsx`
  - `apps/web/tests/components/{RequireRole}.test.tsx` → `apps/web/tests/components/common/`
    (`AuthFormField`, `LoadingScreen`, `ConfirmDeleteDialog` have no existing test to move)

  **Estimated scope:** Medium (4 moved files + ~9 consumer files)

### Checkpoint: Phase 1
- [ ] `pnpm --filter web run {lint,format:check,test,build}` passes
- [ ] `grep -rn "components/AuthFormField\|components/LoadingScreen\|components/RequireRole\|admin/ConfirmDeleteDialog" apps/web/src apps/web/tests` returns nothing
- [ ] Review with human before proceeding

## Phase 2: Top-level infra-consumed components

- [x] Task 2: `AppShell` folder (absorbing `Header`, `Breadcrumbs`) + `RequireAuth` export conversion

  **Description:** `Header.tsx` and `Breadcrumbs.tsx` are used only by `AppShell` — move both to
  `components/AppShell/components/`, converting each to a default export. Fold `AppShell.tsx` into
  `components/AppShell/index.tsx`, updating its two imports to the new relative paths and switching
  its own export to default. Separately (no folder involved — `RequireAuth`'s only consumer is
  `AppRoutes.tsx`, routing infra, per spec rule 9), convert `RequireAuth.tsx` from a named to a
  default export in place. Update `AppRoutes.tsx`'s imports of both `AppShell` and `RequireAuth` to
  default-import syntax (the path segment itself is unchanged for both — folder resolution and no
  move, respectively).

  **Acceptance criteria:**
  - [x] `components/AppShell/index.tsx`, `components/AppShell/components/Header.tsx`,
        `components/AppShell/components/Breadcrumbs.tsx` exist; the old flat paths do not
  - [x] `components/RequireAuth.tsx` is unchanged in location, default-exported
  - [x] `AppRoutes.tsx` imports both as default imports
  - [x] No JSX/props/logic differs from before the move

  **Verification:**
  - [x] `pnpm --filter web run {lint,format:check,test,build}` all pass
  - [x] `grep -rn "^import { *\(AppShell\|RequireAuth\|Header\|Breadcrumbs\)" apps/web/src` returns nothing

  **Dependencies:** None

  **Files likely touched:**
  - `apps/web/src/components/AppShell.tsx` → `apps/web/src/components/AppShell/index.tsx`
  - `apps/web/src/components/Header.tsx` → `apps/web/src/components/AppShell/components/Header.tsx`
  - `apps/web/src/components/Breadcrumbs.tsx` → `apps/web/src/components/AppShell/components/Breadcrumbs.tsx`
  - `apps/web/src/components/RequireAuth.tsx` (export style only, no move)
  - `apps/web/src/AppRoutes.tsx`
  - `apps/web/tests/components/{Header,Breadcrumbs}.test.tsx` → `apps/web/tests/components/AppShell/components/`

  **Estimated scope:** Medium (4 moved/changed files + 1 consumer)

### Checkpoint: Phase 2
- [ ] `pnpm --filter web run {lint,format:check,test,build}` passes
- [ ] Review with human before proceeding

## Phase 3: DashboardPage

- [x] Task 3: `DashboardPage` folder (absorbing `RoleLandingPage`)

  **Description:** `RoleLandingPage.tsx` is used only by `DashboardPage.tsx` on `main` (this spec
  was corrected to match `main`'s actual tree, not the unmerged `feat/hotel-setup-dashboard`
  branch — see spec 0015's note). Move it to `pages/DashboardPage/components/RoleLandingPage.tsx`,
  default-exported. Fold `DashboardPage.tsx` into `pages/DashboardPage/index.tsx`, updating its
  import of `RoleLandingPage` to the new relative path and to default-import syntax (it's already a
  default export itself, per existing `pages/` convention). `AppRoutes.tsx`'s import of
  `DashboardPage` needs no syntax change (already default) and no path change (folder resolution).

  **Acceptance criteria:**
  - [x] `pages/DashboardPage/index.tsx` and `pages/DashboardPage/components/RoleLandingPage.tsx`
        exist; the old flat paths do not
  - [x] `AdminPage.tsx` is untouched and renders identically (it does not consume `RoleLandingPage`
        on `main`, so this task should not need to touch it — if it does, stop and check the spec's
        mapping against current `main` again before proceeding)
  - [x] No JSX/props/logic differs from before the move (a stale comment on `RoleLandingPage`
        claiming `AdminPage` as a second consumer was corrected — it hasn't been true since
        `AdminPage` was rewritten as the resource hub, comment text only, no logic change)

  **Verification:**
  - [x] `pnpm --filter web run {lint,format:check,test,build}` all pass
  - [x] `grep -rn "components/RoleLandingPage" apps/web/src apps/web/tests` returns nothing
  - [ ] Manual check: `pnpm --filter web run dev`, confirm `/dashboard` renders unchanged (deferred
        to Task 6's full smoke pass)

  **Dependencies:** None

  **Files likely touched:**
  - `apps/web/src/pages/DashboardPage.tsx` → `apps/web/src/pages/DashboardPage/index.tsx`
  - `apps/web/src/components/RoleLandingPage.tsx` → `apps/web/src/pages/DashboardPage/components/RoleLandingPage.tsx`
  - `apps/web/tests/components/RoleLandingPage.test.tsx` → `apps/web/tests/pages/DashboardPage/components/RoleLandingPage.test.tsx`

  **Estimated scope:** Small (2 moved files, no consumer changes beyond `DashboardPage` itself)

### Checkpoint: Phase 3
- [ ] `pnpm --filter web run {lint,format:check,test,build}` passes
- [ ] Review with human before proceeding

## Phase 4: Admin pages

- [x] Task 4: `AdminHotelsPage` folder (absorbing `HotelsSection`, which absorbs `HotelFormDialog`)

  **Description:** Leaf-first: move `HotelFormDialog.tsx` to
  `pages/AdminHotelsPage/components/HotelsSection/components/HotelFormDialog.tsx` first, default-
  exported, updating its own `AuthFormField` import to `@/components/common/AuthFormField` (moved in
  Task 1) with default-import syntax. Then fold `HotelsSection.tsx` into
  `pages/AdminHotelsPage/components/HotelsSection/index.tsx`, default-exported, updating its imports
  of `HotelFormDialog` (new relative path) and `ConfirmDeleteDialog` (now `components/common/`).
  Then fold `AdminHotelsPage.tsx` into `pages/AdminHotelsPage/index.tsx`, updating its `HotelsSection`
  import to the new relative path and default-import syntax. `AppRoutes.tsx`'s import of
  `AdminHotelsPage` needs no change (already default, path resolves via the new folder's `index.tsx`).

  **Acceptance criteria:**
  - [x] `pages/AdminHotelsPage/index.tsx`, `.../components/HotelsSection/index.tsx`, and
        `.../HotelsSection/components/HotelFormDialog.tsx` exist; none of the three old
        `components/admin/*` paths do
  - [x] Every moved file is default-exported; every import of it uses default-import syntax
  - [x] No JSX/props/logic differs from before the move

  **Verification:**
  - [x] `pnpm --filter web run {lint,format:check,test,build}` all pass
  - [x] `grep -rn "admin/HotelsSection\|admin/HotelFormDialog" apps/web/src apps/web/tests` returns nothing
  - [ ] Manual check: `pnpm --filter web run dev`, confirm `/admin/hotels` — list, create, edit,
        delete a hotel — still all work (deferred to Task 6's full smoke pass)

  **Dependencies:** Task 1 (needs `AuthFormField` and `ConfirmDeleteDialog` already in `common/`)

  **Files likely touched:**
  - `apps/web/src/components/admin/HotelsSection.tsx` → `apps/web/src/pages/AdminHotelsPage/components/HotelsSection/index.tsx`
  - `apps/web/src/components/admin/HotelFormDialog.tsx` → `.../HotelsSection/components/HotelFormDialog.tsx`
  - `apps/web/src/pages/AdminHotelsPage.tsx` → `apps/web/src/pages/AdminHotelsPage/index.tsx`
  - `apps/web/tests/components/admin/HotelsSection.test.tsx` → `apps/web/tests/pages/AdminHotelsPage/components/HotelsSection/index.test.tsx`

  **Estimated scope:** Medium (3 moved files, 2 nesting levels)

- [x] Task 5: `AdminUsersPage` folder (absorbing `UsersSection`, which absorbs `UserFormDialog`)

  **Description:** Symmetric to Task 4. Leaf-first: move `UserFormDialog.tsx` to
  `pages/AdminUsersPage/components/UsersSection/components/UserFormDialog.tsx`, default-exported,
  updating its `AuthFormField` import to `@/components/common/AuthFormField`. Fold
  `UsersSection.tsx` into `pages/AdminUsersPage/components/UsersSection/index.tsx`, default-
  exported, updating its `UserFormDialog` and `ConfirmDeleteDialog` imports. Fold
  `AdminUsersPage.tsx` into `pages/AdminUsersPage/index.tsx`, updating its `UsersSection` import.

  **Acceptance criteria:**
  - [x] `pages/AdminUsersPage/index.tsx`, `.../components/UsersSection/index.tsx`, and
        `.../UsersSection/components/UserFormDialog.tsx` exist; none of the three old
        `components/admin/*` paths do
  - [x] Every moved file is default-exported; every import of it uses default-import syntax
  - [x] No JSX/props/logic differs from before the move

  **Verification:**
  - [x] `pnpm --filter web run {lint,format:check,test,build}` all pass
  - [x] `grep -rn "admin/UsersSection\|admin/UserFormDialog" apps/web/src apps/web/tests` returns nothing
  - [ ] Manual check: `pnpm --filter web run dev`, confirm `/admin/users` — list, create, edit,
        delete a user — still all work (deferred to Task 6's full smoke pass)

  **Dependencies:** Task 1 (needs `AuthFormField` and `ConfirmDeleteDialog` already in `common/`)

  **Files likely touched:**
  - `apps/web/src/components/admin/UsersSection.tsx` → `apps/web/src/pages/AdminUsersPage/components/UsersSection/index.tsx`
  - `apps/web/src/components/admin/UserFormDialog.tsx` → `.../UsersSection/components/UserFormDialog.tsx`
  - `apps/web/src/pages/AdminUsersPage.tsx` → `apps/web/src/pages/AdminUsersPage/index.tsx`
  - `apps/web/tests/components/admin/UsersSection.test.tsx` → `apps/web/tests/pages/AdminUsersPage/components/UsersSection/index.test.tsx`

  **Estimated scope:** Medium (3 moved files, 2 nesting levels)

### Checkpoint: Phase 4
- [ ] `pnpm --filter web run {lint,format:check,test,build}` passes
- [ ] `components/admin/` contains no `.tsx` files
- [ ] Review with human before proceeding

## Phase 5: Cleanup and final verification

- [x] Task 6: Delete `components/admin/`, full-repo sweep, final verification

  **Description:** List `apps/web/src/components/admin/`'s contents; if empty (expected — Tasks 1,
  4, and 5 moved everything out of it), delete the directory. Then sweep the whole of `apps/web/src`
  and `apps/web/tests` for any remaining reference to an old path or named-import pattern this plan
  covered, and confirm `pages/`, `components/`, and `tests/` each match spec 0015's target tree
  exactly, file for file.

  **Acceptance criteria:**
  - [x] `apps/web/src/components/admin/` no longer exists (also removed the now-empty
        `apps/web/tests/components/admin/`)
  - [x] No file anywhere in `apps/web/src` or `apps/web/tests` imports from any of the pre-migration
        paths listed in spec 0015's "Project Structure" tables
  - [x] `apps/web/src/pages`, `apps/web/src/components`, and `apps/web/tests` match spec 0015's
        target tree exactly

  **Verification:**
  - [x] `pnpm --filter web run {lint,format:check,test,build}` all pass
  - [x] `find apps/web/src/components apps/web/src/pages -type f -name "*.tsx" | sort` matches the
        spec's target file list exactly
  - [ ] Full manual smoke pass: `pnpm --filter web run dev` — log in, visit `/dashboard`, `/admin`,
        `/admin/hotels` (create/edit/delete a hotel), `/admin/users` (create/edit/delete a user), log
        out — deferred to the human; not run automatically per standing preference against
        unprompted browser automation. The automated suite (30 RTL/MSW tests) already exercises all
        of these flows at the component level.

  **Dependencies:** Tasks 1-5

  **Files likely touched:** none new — deletion and verification only

  **Estimated scope:** Small (verification pass)

### Checkpoint: Complete
- [x] `pnpm --filter web run {lint,format:check,test,build}` passes
- [x] Every success criterion in `docs/specs/0015-component-structure-conventions.md` is met
- [ ] Ready for the human to review the branch
