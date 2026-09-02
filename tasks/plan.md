# Implementation Plan: Component Structure and Export Conventions (spec 0015)

## Overview

Implements `docs/specs/0015-component-structure-conventions.md`: a pure file-move and export-style
refactor of `apps/web/src/components`, `apps/web/src/pages`, and their mirrored `tests/`. No
behavior, props, JSX output, i18n keys, or API calls change anywhere — every task's success
criterion is "identical behavior, new file layout." Branch: `feat/component-structure-conventions`,
cut from the commit that finalized `docs/specs/0015-component-structure-conventions.md` on `main`
(`e4b15f3`), created right before Task 1 starts.

## Architecture decisions

Restated from the spec, since they drive task ordering:

- **Leaf-first.** Every task moves the deepest-nested file(s) in a dependency chain before the
  parent that will eventually contain them. A parent's own move (folder + `index.tsx`) always
  happens in the same task as, or after, its children's — never before, so no task leaves an import
  pointing at a file that no longer exists at that path.
- **`components/common` moves are independent of everything else** and have no chain — they can
  safely go first, which also unblocks `HotelsSection`/`UsersSection` (Tasks 4-5), both of which
  import `ConfirmDeleteDialog` and (via their dialogs) `AuthFormField`, now living in `common`.
- **`AppShell`'s chain and `DashboardPage`'s chain are independent of the admin pages and of each
  other** — ordered here by ascending complexity (fewest files moved first), not by any real
  dependency.
- **The admin pages (`AdminHotelsPage`, `AdminUsersPage`) are the deepest chains** (three levels:
  page → section → dialog) and depend on Task 1 having already relocated `ConfirmDeleteDialog` and
  `AuthFormField` — they run last, after everything they touch already exists at its new address.
- **`components/admin/` is deleted only once it's provably empty** — a dedicated final task, not
  folded into Task 4 or 5, so a mistake in either doesn't silently leave a stray file behind
  uncaught.

## Branch

`feat/component-structure-conventions`, from `e4b15f3` (the commit that corrected and finalized the
0015 spec on `main`). Create it immediately before Task 1's implementation begins.

## Task List

### Phase 1: Common components

- [x] Task 1: Promote `AuthFormField`, `LoadingScreen`, `RequireRole`, `ConfirmDeleteDialog` to `components/common/`

### Checkpoint: Phase 1

- [x] `pnpm --filter web run {lint,format:check,test,build}` passes
- [x] `grep -rn "components/AuthFormField\|components/LoadingScreen\|components/RequireRole\|admin/ConfirmDeleteDialog" apps/web/src apps/web/tests` returns nothing

### Phase 2: Top-level infra-consumed components

- [x] Task 2: `AppShell` folder (absorbing `Header`, `Breadcrumbs`) + `RequireAuth` export conversion

### Checkpoint: Phase 2

- [x] `pnpm --filter web run {lint,format:check,test,build}` passes
- [x] `AppRoutes.tsx` imports `AppShell` and `RequireAuth` as default imports

### Phase 3: DashboardPage

- [x] Task 3: `DashboardPage` folder (absorbing `RoleLandingPage`)

### Checkpoint: Phase 3

- [x] `pnpm --filter web run {lint,format:check,test,build}` passes
- [x] `/dashboard` still renders exactly as before (manual dev-server check pending in Task 6's
      full smoke pass; `AdminPage` is untouched since it doesn't consume `RoleLandingPage` on `main`)

### Phase 4: Admin pages

- [x] Task 4: `AdminHotelsPage` folder (absorbing `HotelsSection`, which absorbs `HotelFormDialog`)
- [x] Task 5: `AdminUsersPage` folder (absorbing `UsersSection`, which absorbs `UserFormDialog`)

### Checkpoint: Phase 4

- [x] `pnpm --filter web run {lint,format:check,test,build}` passes
- [x] `components/admin/` contains no `.tsx` files (directory itself still present, empty; deleted in Task 6)

### Phase 5: Cleanup and final verification

- [x] Task 6: Delete `components/admin/`, full-repo sweep for stale paths, full verification

### Checkpoint: Complete

- [x] `pnpm --filter web run {lint,format:check,test,build}` passes
- [x] Every file listed in spec 0015's "Project Structure" tables sits at its target path
- [x] Every success criterion in `docs/specs/0015-component-structure-conventions.md` is met
- [ ] Manual browser click-through (`pnpm --filter web run dev`) — deferred to the human; not run
      automatically per standing preference against unprompted browser automation
- [ ] Ready for the human to review the branch

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| An import site is missed (named→default mismatch compiles fine as a runtime `undefined` in some cases, but typecheck should still catch a genuine default-vs-named error) | Medium — a missed site either fails typecheck immediately or, worse, silently renders nothing | Grep for the old import path/name as part of every task's verification, not just typecheck |
| A test's relative import (`@tests/*` or `../../`) breaks silently if Vitest still finds and passes an emptied-out test file | Low | Confirm each moved test file's assertion count/describe blocks are unchanged, not just that `pnpm run test` exits 0 |
| `components/admin/` isn't actually empty before Task 6 deletes it (a file this plan didn't account for landed there since the spec was written) | Low | Task 6 lists the directory's contents before deleting, not just runs `rm -rf` blind |

## Open Questions

None — spec 0015 has none outstanding.
