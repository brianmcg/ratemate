# Spec: Component Directory Structure and Export Conventions

**Status:** implemented; landed on `feat/component-structure-conventions` 2026-09-02, awaiting human
review before merge to `main`. Its plan is archived under `docs/plans/`.

## Objective

`apps/web/src/components` and `apps/web/src/pages` have grown ad hoc: some files use named exports (`export { Header }`), some use default exports (`pages/*`); some feature components sit in a flat `components/admin/` folder regardless of how widely they're actually reused; nothing distinguishes "shared across the app" from "private to one screen." This spec codifies a single convention for both directories, decided in conversation, and maps every existing file to its target location so the follow-up plan can execute it as a pure structural refactor — no behavior, props, or JSX output changes anywhere.

Confirmed rules:

1. Every authored `.tsx` component file's component is its **default export**.
2. `src/components/ui/` (shadcn-generated) is **fully exempt** from every rule below — untouched, regenerated only via the `shadcn` CLI per `apps/web/CLAUDE.md`.
3. A component reused across unrelated parts of the app (no shared component ancestor) lives in `src/components/common/`.
4. A component used by exactly one parent nests inside that parent's own folder: `Parent/index.tsx` + `Parent/components/Child.tsx` (or `Parent/components/Child/index.tsx` if `Child` itself has private-only children). This applies recursively, and applies equally whether `Parent` is a page or a component — a page with a private-only child becomes `pages/Parent/index.tsx` the same way a component would.
5. Two-or-more siblings that share a common parent and both use some child (but nothing outside that parent's subtree does) — that child lives in the shared parent's own `components/` folder, not promoted to `common` and not duplicated.
6. Hooks/utils used only by one component get `hooks/`/`utils/` folders beside that component's own `components/` folder, as needed (none currently exist under `apps/web/src/components` or `src/pages`, so this rule has no file to move today — it constrains future additions).
7. A page or component with **no** private-only child stays a flat file — folder nesting only happens where there's something to nest.
8. `tests/` mirrors `src/`'s structure exactly, including new folder nesting (`apps/web/CLAUDE.md`'s existing "mirrors `src/`" convention, extended to match the new layout).
9. A component whose only consumer is routing/app infrastructure (`AppRoutes.tsx`, `App.tsx` — not itself a page or component governed by these rules) has no page/component parent to nest under, so it stays a flat top-level file or folder directly under `src/components/` (e.g. `AppShell`, `RequireAuth`).

## Tech Stack

`apps/web` only: React 19, Vite, TypeScript, Tailwind 4. No new dependencies — this is a file-layout and export-style change, not a behavior change.

## Commands

Run from `apps/web/`:

```
pnpm run dev
pnpm run test
pnpm run test:watch
pnpm run lint
pnpm run typecheck      # via `tsc -b`, part of `pnpm run build`
pnpm run format:check
```

## Project Structure

Full current → target mapping, derived by tracing every import in `apps/web/src` (`components/`, `pages/`, `AppRoutes.tsx`).

### `src/pages/`

| Current | Target | Why |
| --- | --- | --- |
| `pages/LoginPage.tsx` | unchanged (flat) | no private-only children |
| `pages/RegisterPage.tsx` | unchanged (flat) | no private-only children |
| `pages/AdminPage.tsx` | unchanged (flat) | no private-only children |
| `pages/DashboardPage.tsx` | `pages/DashboardPage/index.tsx` | gains a private child |
| `components/RoleLandingPage.tsx` | `pages/DashboardPage/components/RoleLandingPage.tsx` | used only by `DashboardPage` |
| `pages/AdminHotelsPage.tsx` | `pages/AdminHotelsPage/index.tsx` | gains a private child |
| `components/admin/HotelsSection.tsx` | `pages/AdminHotelsPage/components/HotelsSection/index.tsx` | used only by `AdminHotelsPage`; itself has a private child |
| `components/admin/HotelFormDialog.tsx` | `pages/AdminHotelsPage/components/HotelsSection/components/HotelFormDialog.tsx` | used only by `HotelsSection` |
| `pages/AdminUsersPage.tsx` | `pages/AdminUsersPage/index.tsx` | gains a private child |
| `components/admin/UsersSection.tsx` | `pages/AdminUsersPage/components/UsersSection/index.tsx` | used only by `AdminUsersPage`; itself has a private child |
| `components/admin/UserFormDialog.tsx` | `pages/AdminUsersPage/components/UsersSection/components/UserFormDialog.tsx` | used only by `UsersSection` |

### `src/components/`

| Current | Target | Why |
| --- | --- | --- |
| `components/AuthFormField.tsx` | `components/common/AuthFormField.tsx` | used by `LoginPage`, `RegisterPage`, `HotelFormDialog`, `UserFormDialog` — no shared parent |
| `components/LoadingScreen.tsx` | `components/common/LoadingScreen.tsx` | used by `RequireAuth`, `AppRoutes`, `DashboardPage`, `LoginPage`, `RegisterPage` |
| `components/RequireRole.tsx` | `components/common/RequireRole.tsx` | used by `AppRoutes`, `LoginPage`, `RegisterPage` (its `dashboardPathForRole` export stays alongside as a named export — rule 1 only governs the component itself) |
| `components/admin/ConfirmDeleteDialog.tsx` | `components/common/ConfirmDeleteDialog.tsx` | used by both `HotelsSection` and `UsersSection`, which share no component parent (mutually-exclusive routes) |
| `components/AppShell.tsx` | `components/AppShell/index.tsx` | gains private children |
| `components/Header.tsx` | `components/AppShell/components/Header.tsx` | used only by `AppShell` |
| `components/Breadcrumbs.tsx` | `components/AppShell/components/Breadcrumbs.tsx` | used only by `AppShell` |
| `components/RequireAuth.tsx` | unchanged (flat, top-level) | only consumer is `AppRoutes.tsx` (infra, not a governed parent) |
| `components/ui/*` | unchanged | exempt (rule 2) |
| `components/admin/` (directory) | deleted | empty once the three files above move out |

### `tests/`

Mirrors the above 1:1. Concretely:

```
tests/components/admin/HotelsSection.test.tsx → tests/pages/AdminHotelsPage/components/HotelsSection/index.test.tsx
tests/components/admin/UsersSection.test.tsx  → tests/pages/AdminUsersPage/components/UsersSection/index.test.tsx
tests/components/Header.test.tsx              → tests/components/AppShell/components/Header.test.tsx
tests/components/Breadcrumbs.test.tsx         → tests/components/AppShell/components/Breadcrumbs.test.tsx
tests/components/RequireRole.test.tsx         → tests/components/common/RequireRole.test.tsx
tests/components/RoleLandingPage.test.tsx     → tests/pages/DashboardPage/components/RoleLandingPage.test.tsx
tests/components/RequireAuth.test.tsx         → unchanged
tests/pages/AdminPage.test.tsx                → unchanged
tests/pages/LoginPage.test.tsx                → unchanged
tests/pages/RegisterPage.test.tsx             → unchanged
```

No test currently exists for `AuthFormField`, `LoadingScreen`, `ConfirmDeleteDialog`, `HotelFormDialog`, `UserFormDialog`, `DashboardPage` itself, `AdminHotelsPage`, `AdminUsersPage`, or `AppShell` — nothing to move for those; they simply land at their new path if a test is ever added.

## Code Style

- Every moved component file switches its export from `export { Foo }` to `export default function Foo(...)` (or `function Foo() {…}; export default Foo;`), and every import site updates from `import { Foo } from '...'` to `import Foo from '...'`.
- `pages/*.tsx` files already use default exports today — unchanged by rule 1, only their location changes where they gain a folder.
- `components/ui/*` keeps its current named-export style untouched (rule 2).
- A file that exports something besides the component (e.g. `RequireRole.tsx`'s `dashboardPathForRole`) keeps that as an additional named export alongside the new default export.
- No JSX, props, hooks, or logic changes anywhere — this is a pure move-and-rename refactor. If a file's content needs to change for a reason other than the export line and its own imports, that's out of scope here and should be flagged, not folded in.

## Testing Strategy

No new test *cases* — existing assertions carry over verbatim to their new path, with only import paths updated to match the moved source file. After each file (or small group of related files) is migrated, run `pnpm --filter web run test`, `typecheck`, and `lint` before moving to the next, per `apps/web/CLAUDE.md`'s existing suite and the incremental-implementation convention already used on this repo's other specs. A green suite after every step is what proves zero behavior change — this spec has no new user-facing acceptance criteria to test beyond "still works exactly as before."

## Boundaries

- **Always:** update every import site when a file moves (grep for the old path/name before considering a file done); keep `tests/` mirroring `src/` exactly after every move; run `pnpm --filter web run test`, `typecheck`, `lint`, and `format:check` after each migrated slice, not just at the end.
- **Ask first:** any existing file whose usage doesn't cleanly fit rules 3-9 once work begins (this spec's mapping table is believed exhaustive as of this writing, but new files may have landed since); any case where preserving `tests/` mirroring `src/` would require restructuring a test's actual assertions, not just its path.
- **Never:** touch `components/ui/*`; change any component's props, JSX output, i18n keys, or API calls; rename a component's identifier (only its export style and file location change); introduce a `hooks/`/`utils/` folder where none is needed yet (rule 6 has no file to move today).

## Success Criteria

- Every file in the "Project Structure" tables above sits at its target path, with no other `.tsx` file's behavior changed.
- Every component file outside `components/ui/` uses a default export for its component.
- `tests/` mirrors `src/` exactly, including the new nesting.
- `components/admin/` no longer exists.
- `pnpm --filter web run test`, `typecheck`, `lint`, and `format:check` all pass.

## Open Questions

None outstanding — resolved in the conversation preceding this spec (shadcn exemption, the shared-siblings-without-a-common-parent case, and pages absorbing single-use children were all explicitly decided).
