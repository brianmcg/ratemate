# Implementation Plan: Admin foundation (spec 0013)

## Overview

Implements `docs/specs/0013-admin-foundation.md`: delete the `rooms` entity, flip hotel ownership
from `users.hotel_id` to `hotels.owner_id`, and give admin full CRUD on Hotels and Users, in both
`apps/api` and `apps/web`. Branch: `feat/admin-foundation`, cut from this commit once this plan is
approved — created right before Task 1 starts, not before.

## Architecture decisions

Restated from the spec, since they drive task ordering:

- **Schema flip is the load-bearing dependency.** Everything touching hotel ownership, the auth
  session's `hotelId`, or the Users CRUD service layer depends on `hotels.owner_id` existing and
  being the source of truth. It lands in two migrations (nullable + backfill, then constrained +
  old column dropped), not one, because a backfill can't be `drizzle-kit generate`d.
- **Rooms removal is independent** of the ownership flip — it can be done first, last, or
  interleaved; this plan puts it first since it's pure deletion and de-risks nothing else.
- **API before UI.** No mock-server convention exists in this repo for building `apps/web` ahead of
  a real endpoint (per `apps/web/CLAUDE.md`'s own note that path/shape drift already isn't caught at
  compile time) — building the UI against endpoints that don't exist yet would add exactly that
  kind of untested seam. Hotels and Users API work both land before their respective UI slices.
- **CLAUDE.md edits travel with the change that makes them true**, per the project's own convention
  that these files describe the system as it is — not as a separate cleanup pass at the end.

## Branch

`feat/admin-foundation`, from the commit that added `docs/specs/0013-admin-foundation.md`
(`bb30d12`). Create it immediately before Task 1's implementation begins.

## Task List

### Phase 1: Foundation — permission rename, Rooms removal, schema flip

- [x] Task 1: Rename `LIST_ALL_USERS` to `MANAGE_ANY_USER`
- [x] Task 2: Delete Rooms — API code
- [x] Task 3: Delete Rooms — tests and documentation
- [ ] Task 4: Migration 1/2 — add `hotels.owner_id` (nullable) and backfill
- [ ] Task 5: Migration 2/2 — constrain `hotels.owner_id`, drop `users.hotel_id`

### Checkpoint: Foundation

- [ ] `pnpm --filter api run {lint,typecheck,format:check,test,build}` passes
- [ ] `pnpm --filter api run db:migrate` applies cleanly against a fresh database
- [ ] `grep -rn "rooms" apps/api/src apps/api/tests` (case-insensitive) returns nothing
- [ ] Review with human before proceeding — this phase is the one with real migration risk

### Phase 2: Ownership-flip ripple + Hotels admin CRUD

- [ ] Task 6: Auth/session `hotelId` becomes a join, not a column
- [ ] Task 7: Admin can create and reassign hotels by owner

### Checkpoint: Hotels

- [ ] `pnpm --filter api run {lint,typecheck,format:check,test,build}` passes
- [ ] Login, `/auth/me`, and register all report the correct `hotelId` (null, or the owned hotel)
- [ ] An admin can create a hotel for another user, and reassign an existing hotel's owner

### Phase 3: Users admin CRUD (API)

- [ ] Task 8: Users CRUD — schema, service, routes

### Checkpoint: Users API

- [ ] `pnpm --filter api run {lint,typecheck,format:check,test,build}` passes
- [ ] Admin can create, view, edit (including role), and delete a user via the API
- [ ] Deleting a user who owns a hotel also deletes that hotel

### Phase 4: Admin UI (web)

- [ ] Task 9: Shared list/form primitives + Hotels CRUD UI
- [ ] Task 10: Users CRUD UI

### Checkpoint: Complete

- [ ] `pnpm --filter web run {lint,typecheck,format:check,test,build}` passes
- [ ] `/admin` lists Hotels and Users, each with working create/view/edit/delete
- [ ] Every success criterion in `docs/specs/0013-admin-foundation.md` is met
- [ ] Ready for the human to review the branch

---

## Task 1: Rename `LIST_ALL_USERS` to `MANAGE_ANY_USER`

**Description:** Rename the permission constant so it reads consistently with `MANAGE_ANY_HOTEL`
before any new `/v1/users` routes are added under it. Pure rename, no behavior change yet — `GET
/v1/users` is still the only route gated by it until Task 8.

**Acceptance criteria:**
- [ ] `LIST_ALL_USERS` no longer exists anywhere in `apps/api/src`; `MANAGE_ANY_USER` replaces it
- [ ] `ROLE_PERMISSIONS.admin` lists `[MANAGE_ANY_HOTEL, MANAGE_ANY_USER]`
- [ ] `GET /v1/users` still requires the (renamed) permission; existing tests for it still pass

**Verification:**
- [ ] `pnpm --filter api run test -- --test-name-pattern users`
- [ ] `pnpm --filter api run typecheck`

**Dependencies:** None

**Files likely touched:**
- `apps/api/src/utils/auth.ts`
- `apps/api/src/routes/users/users.routes.ts`
- `apps/api/tests/routes/users/users.test.ts`

**Estimated scope:** XS (1-2 files)

## Task 2: Delete Rooms — API code

**Description:** Remove the `rooms` route tree, its schema/service, its DB table, and its mount
point in the hotels tree. This is the code half of Rooms removal; tests and documentation follow in
Task 3 so each task stays independently verifiable.

**Acceptance criteria:**
- [ ] `apps/api/src/routes/rooms/` is deleted
- [ ] `hotels.routes.ts` no longer imports or registers `roomRoutes`
- [ ] `src/db/schema/rooms.ts` is deleted; `src/db/schema/index.ts` no longer exports it
- [ ] A generated migration drops the `rooms` table
- [ ] `RoomNotFound` and `RoomNumberTaken` are removed from `errors.ts`

**Verification:**
- [ ] `pnpm --filter api run db:generate` produces only the expected `DROP TABLE rooms` migration
- [ ] `pnpm --filter api run db:migrate` applies it against the dev database
- [ ] `pnpm --filter api run typecheck`

**Dependencies:** None

**Files likely touched:**
- `apps/api/src/routes/rooms/*` (deleted)
- `apps/api/src/routes/hotels/hotels.routes.ts`
- `apps/api/src/db/schema/rooms.ts` (deleted), `apps/api/src/db/schema/index.ts`
- `apps/api/src/utils/errors.ts`
- generated migration file(s)

**Estimated scope:** M (deletion-heavy; few files hand-edited)

## Task 3: Delete Rooms — tests and documentation

**Description:** Remove the now-orphaned test suite and correct the three `apps/api/CLAUDE.md`
statements that named Rooms as a template or a hotel-scoped example, per the spec's "Documentation
to update" items 3, 4, and 5.

**Acceptance criteria:**
- [ ] `apps/api/tests/routes/rooms/` is deleted
- [ ] `apps/api/CLAUDE.md`'s "When adding a route or resource" points at `src/routes/users/` instead
  of `src/routes/rooms/` (note: `src/routes/users/` doesn't have route/service/schema files split
  out this way until Task 8 lands — leave a placeholder note here if needed, or sequence this edit
  into Task 8 instead if it reads better once that structure exists)
- [ ] The project map's `src/routes/hotels/` entry drops its `routes/rooms/` mention
- [ ] The two rooms-specific bullets under "When changing the schema or writing a migration" are
  deleted

**Verification:**
- [ ] `pnpm --filter api run test` (full suite, confirms nothing still references deleted tests)
- [ ] Manual read-through of the edited `CLAUDE.md` sections

**Dependencies:** Task 2

**Files likely touched:**
- `apps/api/tests/routes/rooms/*` (deleted)
- `apps/api/CLAUDE.md`

**Estimated scope:** S (2 files/dirs)

## Task 4: Migration 1/2 — add `hotels.owner_id` (nullable) and backfill

**Description:** First half of the ownership flip. Add `hotels.owner_id` as a nullable FK to
`users.id` (no `NOT NULL`/`UNIQUE` yet — added in Task 5, once backfilled), generate that migration,
then hand-write a data migration backfilling it from the current `users.hotel_id` for any existing
row, and apply both.

**Acceptance criteria:**
- [ ] `hotels.owner_id uuid, nullable, references users.id` exists after migration
- [ ] A custom migration (`drizzle-kit generate --custom`) backfills `owner_id` from
  `users.hotel_id` for every hotel that has an owner today
- [ ] Both migrations apply cleanly via `db:migrate`, in order, against a database seeded with at
  least one hotel/owner pair (to prove the backfill logic, not just that it's a no-op on empty data)

**Verification:**
- [ ] `pnpm --filter api run db:migrate`
- [ ] A manual query (or a throwaway test) confirms `hotels.owner_id` matches `users.hotel_id` for
  every existing row post-backfill

**Dependencies:** None (independent of Rooms removal)

**Files likely touched:**
- `apps/api/src/db/schema/hotels.ts`
- generated migration file
- hand-written custom migration file

**Estimated scope:** S-M

## Task 5: Migration 2/2 — constrain `hotels.owner_id`, drop `users.hotel_id`

**Description:** Second half of the flip. Add `NOT NULL` and `UNIQUE` to `hotels.owner_id` and
`ON DELETE CASCADE`; drop `users.hotel_id` and its now-unused index from `src/db/schema/users.ts`.
After this task, `users.hotel_id` no longer exists anywhere — every reader of it (Task 6 onward)
must already be updated, or the build fails, which is the intended guard.

**Acceptance criteria:**
- [ ] `hotels.owner_id` is `NOT NULL UNIQUE REFERENCES users.id ON DELETE CASCADE`
- [ ] `users.hotel_id` and its index no longer exist in the schema or the database after migrating
- [ ] `pnpm --filter api run typecheck` fails loudly if any code still reads `users.hotel_id` —
  confirming this task is only safe to land together with, or immediately followed by, Task 6

**Verification:**
- [ ] `pnpm --filter api run db:migrate`
- [ ] `pnpm --filter api run typecheck` (expected to fail until Task 6 lands in the same session —
  treat Tasks 5 and 6 as one commit if `typecheck` can't pass in between)

**Dependencies:** Task 4

**Files likely touched:**
- `apps/api/src/db/schema/hotels.ts`
- `apps/api/src/db/schema/users.ts`
- generated migration file

**Estimated scope:** S

## Task 6: Auth/session `hotelId` becomes a join, not a column

**Description:** Update every reader of `users.hotel_id` to instead compute it via
`LEFT JOIN hotels ON hotels.owner_id = users.id`, per the spec's "Auth/session ripple" section.
`packages/schemas`' `Session` type needs no change — only where the field's value comes from.

**Acceptance criteria:**
- [ ] `authenticate()` (`apps/api/src/utils/auth.ts`) populates `request.user.hotelId` via the join
- [ ] `registerUser` still returns `hotelId: null` (a brand-new account never has one; no query
  needed)
- [ ] `authenticateUser` (login) resolves the caller's `hotelId` via the same join
- [ ] `toSessionResponse` (`auth.routes.ts`) takes the resolved `hotelId` as an explicit parameter
  rather than reading it off a `User` row
- [ ] `scope.ts`'s `me` resolution needs no separate change (it already reads
  `request.user.hotelId`, now populated correctly by `authenticate()`) — confirmed, not assumed, by
  the tests below

**Verification:**
- [ ] `pnpm --filter api run test -- --test-name-pattern auth`
- [ ] A test: register → `hotelId: null`; create a hotel; re-fetch `/auth/me` → `hotelId` matches
- [ ] A test: log out, log back in → `hotelId` still correct
- [ ] `pnpm --filter api run typecheck` passes (this is what proves Task 5 is fully absorbed)

**Dependencies:** Task 5

**Files likely touched:**
- `apps/api/src/utils/auth.ts`
- `apps/api/src/routes/auth/auth.service.ts`
- `apps/api/src/routes/auth/auth.routes.ts`
- `apps/api/tests/routes/auth/auth.test.ts`

**Estimated scope:** M

## Task 7: Admin can create and reassign hotels by owner

**Description:** Implements the spec's "Hotels: what's new" section end to end: `createOwnHotel`
becomes a plain insert against `hotels.owner_id` (no more claim-transaction or
`HotelAlreadyOwned`-by-race); `POST /v1/hotels` grows an admin branch requiring `ownerId`; `PATCH`
grows the same optional field for reassignment; both directions of constraint violation (duplicate
owner → 409, unknown owner → 404) are translated; `AdminCannotOwnHotel` is deleted.

**Acceptance criteria:**
- [ ] Non-admin `POST /v1/hotels` behaves exactly as before (self-service, no `ownerId`)
- [ ] Non-admin sending `ownerId` gets `PermissionRequired` (403)
- [ ] Admin omitting `ownerId` gets the new `OwnerRequired` (400)
- [ ] Admin targeting an already-owned user gets `HotelAlreadyOwned` (409)
- [ ] Admin targeting a nonexistent user gets the new `UserNotFound` (404)
- [ ] Admin can `PATCH` an existing hotel's `ownerId` to reassign it, same validation rules
- [ ] `hotelResponseSchema` includes `ownerId`
- [ ] `AdminCannotOwnHotel` no longer exists anywhere

**Verification:**
- [ ] `pnpm --filter api run test -- --test-name-pattern hotels`
- [ ] `pnpm --filter api run {lint,typecheck,format:check,build}`

**Dependencies:** Task 5 (needs `hotels.owner_id` fully in place)

**Files likely touched:**
- `apps/api/src/routes/hotels/hotels.service.ts`
- `apps/api/src/routes/hotels/hotels.routes.ts`
- `apps/api/src/routes/hotels/hotels.schema.ts`
- `apps/api/src/utils/errors.ts`
- `apps/api/tests/routes/hotels/hotels.test.ts`

**Estimated scope:** M (5 files)

## Task 8: Users CRUD — schema, service, routes

**Description:** Implements the spec's full "Users: new CRUD surface" section: `POST`, `GET /:id`,
`PATCH`, `DELETE` on `/v1/users`, all gated by `MANAGE_ANY_USER` (Task 1). `accountSchema` keeps its
`hotelId` field, now computed the same way Task 6 computes it for sessions. Includes the
`apps/api/CLAUDE.md` edit for "no HTTP path to admin" (spec item 1) and the route-table edit (item
2), since both become true exactly here. If Task 3 deferred the "template" doc edit (item 3), land
it here too, once `src/routes/users/` actually has the schema/service/routes split to point at.

**Acceptance criteria:**
- [ ] `POST /v1/users` creates an account (email, name, password, role); duplicate email → 409
- [ ] `GET /v1/users/:id` 404s (`UserNotFound`) for a nonexistent id, else returns the account
- [ ] `PATCH /v1/users/:id` updates any subset of email/name/role/password; role MAY change to or
  from `admin`; an absent `password` leaves the stored hash untouched
- [ ] `DELETE /v1/users/:id` removes the account; if it owned a hotel, that hotel is gone too
  (cascade from Task 5's `ON DELETE CASCADE`), verified by a follow-up `GET` on the hotel 404ing
- [ ] No self-account guard exists — an admin can edit or delete their own account
- [ ] All four routes require `authenticate` + `MANAGE_ANY_USER`; mutating ones require `requireCsrf`

**Verification:**
- [ ] `pnpm --filter api run test -- --test-name-pattern users`
- [ ] `pnpm --filter api run {lint,typecheck,format:check,build}`

**Dependencies:** Task 1, Task 5

**Files likely touched:**
- `apps/api/src/routes/users/users.schema.ts`
- `apps/api/src/routes/users/users.service.ts`
- `apps/api/src/routes/users/users.routes.ts`
- `apps/api/tests/routes/users/users.test.ts`
- `apps/api/CLAUDE.md`

**Estimated scope:** M-L (5 files, but one vertical slice — do not split by verb)

## Task 9: Shared list/form primitives + Hotels CRUD UI

**Description:** First `apps/web` slice. Adds whatever shadcn primitives the admin tables/forms need
(`table`, and a form-surface primitive — `dialog` or `sheet`, per `apps/web/CLAUDE.md`'s existing
shadcn convention), replaces the `AdminPage` placeholder with a real page, and delivers the full
Hotels vertical: list, create, view, edit, delete — end to end against Task 7's API. Users reuses
these primitives in Task 10, so get the generic pieces (a table component, a form-dialog pattern)
right here rather than duplicating per-resource.

**Acceptance criteria:**
- [ ] `/admin` renders a Hotels table (name, owner, created date) sourced from `GET /v1/hotels`
- [ ] A Create button opens a form (name + owner picker) that calls `POST /v1/hotels`
- [ ] Each row has working View, Edit (calls `PATCH`), and Delete (confirm, then `DELETE`) actions
- [ ] TanStack Query cache updates on each mutation's `onSuccess`, per `apps/web/CLAUDE.md`
- [ ] Component tests cover list rendering, create, edit, and delete-with-confirmation

**Verification:**
- [ ] `pnpm --filter web run test`
- [ ] `pnpm --filter web run {lint,typecheck,format:check,build}`
- [ ] Manual check: log in as the seeded admin, exercise create/edit/delete against a running API

**Dependencies:** Task 7

**Files likely touched:**
- `apps/web/src/components/ui/table.tsx`, `.../dialog.tsx` (or `sheet.tsx`) — shadcn-generated
- `apps/web/src/pages/AdminPage.tsx`
- `apps/web/src/components/admin/HotelsTable.tsx`
- `apps/web/src/components/admin/HotelFormDialog.tsx`
- `apps/web/tests/components/admin/*.test.tsx`

**Estimated scope:** L — if it doesn't fit one session, split into "Hotels list + view" and "Hotels
create/edit/delete" before starting, once the actual component shape is clearer

## Task 10: Users CRUD UI

**Description:** Second `apps/web` slice, same shape as Task 9 but for Users, reusing the table and
form-dialog primitives it established. Role is a select input; password is only shown/settable on
create and as an optional "set new password" field on edit, per the spec.

**Acceptance criteria:**
- [ ] `/admin` renders a Users table (email, name, role, hotel) sourced from `GET /v1/users`
- [ ] Create form: email, name, password, role
- [ ] Edit form: email, name, role, optional new password
- [ ] Delete asks for confirmation, then calls `DELETE /v1/users/:id`
- [ ] Component tests cover list rendering, create, edit (including a role change), and delete

**Verification:**
- [ ] `pnpm --filter web run test`
- [ ] `pnpm --filter web run {lint,typecheck,format:check,build}`
- [ ] Manual check against a running API

**Dependencies:** Task 8, Task 9

**Files likely touched:**
- `apps/web/src/components/admin/UsersTable.tsx`
- `apps/web/src/components/admin/UserFormDialog.tsx`
- `apps/web/src/pages/AdminPage.tsx`
- `apps/web/tests/components/admin/*.test.tsx`

**Estimated scope:** M

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Migration split (Tasks 4-5) leaves the DB briefly in a state where `typecheck` fails between them | Med | Land Tasks 5 and 6 in the same working session/commit if needed — noted explicitly in Task 5 |
| Backfill migration is untestable against an empty dev DB | Low | Task 4's verification explicitly requires seeding a hotel/owner pair first |
| `hotels.owner_id UNIQUE NOT NULL` migration fails if any existing hotel has no linkable owner | Med | Only possible if `users.hotel_id` already pointed at a deleted/invalid user — check before Task 5 if the dev DB has any real data; if it's empty, this risk doesn't apply |
| Task 8 is a large single vertical slice (4 verbs, one file each) | Low | Explicitly kept as one task per the spec's "one bounded, cohesive slice" framing — split further only if it proves too large in practice |
| Task 9's file/scope estimate is provisional (component shape isn't fixed yet) | Med | Task 9 itself says to split further once the shape is clear, before starting |

## Open Questions

None blocking. Task 3's `CLAUDE.md` "template" edit may make more sense folded into Task 8 once
`src/routes/users/` exists in its final form — noted inline on both tasks; resolve at implementation
time rather than now.
