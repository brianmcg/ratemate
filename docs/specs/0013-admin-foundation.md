# Spec: Admin foundation — drop Rooms, flip hotel ownership, full admin CRUD

**Status:** implemented; landed on `feat/admin-foundation` 2026-09-01, awaiting human review before
merge to `main`. Its plan is archived under `docs/plans/`.
**Source:** confirmed intent via `interview-me`, 2026-09-01. See project memory
`ratemate-product-context`, `ratemate-v1-prototype`, `ratemate-admin-and-schema-decisions` for the
full interview trail.
**Conventions:** `CLAUDE.md` (root, `apps/api/`, `apps/web/`) governs. This spec both follows it and
edits three of its rules that this change makes false — see "Documentation to update" below.

## Objective

RateMate's actual product (confirmed via interview, not yet designed) is a room-**pricing** tool: a
hotel manager looks at past bookings and gets a suggested room rate. The account model for that
product is simple and now confirmed final: **exactly one hotel manager per hotel, exactly one hotel
per manager.** No hotel chains, no per-hotel staff accounts, no room-type segmentation — the
stakeholder's own earlier prototype (`~/Repos/ratemate-v1`) confirms the real workflow operates on
whole-hotel daily aggregates (occupancy, ADR, on-the-books), never per-room data.

Three foundational gaps stand between that confirmed shape and what's built today:

1. `rooms` (number, beds) models per-room inventory nothing in the actual product needs. It exists
   only because it was guessed at, before the real product was understood.
2. Hotel ownership lives on `users.hotel_id` — nullable, not unique, enforced procedurally by an
   insert-then-claim transaction. Once "always exactly one hotel per owner" is a permanent fact
   rather than a convenience, the constraint belongs in the schema, not application code.
3. `admin` today can only **list** hotels and users (`GET /v1/hotels`, `GET /v1/users`). The
   confirmed requirement is unrestricted CRUD: create, view, edit, delete, on both, no exceptions.

**Success looks like:** `rooms` no longer exists anywhere in the codebase or database. A hotel row
always has exactly one owner, enforced by the schema. `/admin` lists Hotels and Users and lets an
admin create, view, edit, and delete either.

## Scope

**In:** dropping `rooms` (table, routes, schema, service, tests); replacing `users.hotel_id` with
`hotels.owner_id`; `POST`/`PATCH /v1/hotels` accepting an admin-supplied owner; a full `/v1/users`
CRUD surface (today only registration and an admin-only list exist); the `AdminPage` UI for both
resources; the permission-map and `CLAUDE.md` edits this makes necessary.

**Out:** the booking/pricing feature itself — its schema waits on a workflow conversation with the
actual stakeholder, not this spec. Hotel chains, multi-hotel ownership, and per-hotel multi-user
roles (hotel_admin/employee) — raised during the interview and explicitly ruled out, not deferred.
Any room or room-type concept — it returns only if a future stakeholder conversation says pricing
needs to vary per room type, which nothing today indicates.

## Data model

### Before

```
users(id, email, name, password_hash, role, hotel_id NULLABLE → hotels.id ON DELETE SET NULL, ...)
hotels(id, name, ...)
rooms(id, hotel_id NOT NULL → hotels.id ON DELETE CASCADE, number, beds, ...)
```

`users.hotel_id`'s own comment already flags the asymmetry: "deliberately not unique: one account
per hotel is enforced at registration" — i.e. procedurally, not by the schema.

### After

```
users(id, email, name, password_hash, role, ...)          -- hotel_id column removed
hotels(id, owner_id NOT NULL UNIQUE → users.id ON DELETE CASCADE, name, ...)
```

`rooms` removed entirely.

**Why the FK flips, not just moves:** "every hotel has exactly one owner" is a permanent structural
fact — a hotel is never created without one — so `NOT NULL UNIQUE` on `hotels.owner_id` is true by
construction. "Every user has exactly one hotel" is not: an `admin` account never has one, and even
a `user`-role account has a gap between registering and creating their hotel. A constraint can only
live where the fact is actually permanent.

**Why `hotels.id` stays its own uuid, not a shared primary key with `users.id`:** `hotels` is the
anchor future product data (bookings, rates) will reference. If a hotel's identity were the same id
as its manager's account, reassigning a hotel to a different manager — an ordinary account event,
unrelated to the chain/multi-user ideas this spec rules out — would force either changing the
hotel's own identity or rewriting every row of history that references it. A separate `hotels.id`
plus a reassignable `owner_id` column means `UPDATE hotels SET owner_id = ...` moves ownership
without touching a single historical row. Cheap to get right now; expensive to unwind once booking
history exists.

**`ON DELETE CASCADE`:** deleting a user who owns a hotel deletes that hotel too, declared once in
the schema rather than decided in application code — consistent with the existing "deleting a hotel
cascades its rooms" pattern (rooms itself is gone, but the precedent holds).

### Migration

Two migrations, since a backfill can't be `drizzle-kit generate`d automatically:

1. `db:generate` after adding `hotels.owner_id` **nullable** (no `NOT NULL`/`UNIQUE` yet) and
   removing `rooms` from `src/db/schema/`. Apply, then hand-write a data migration (`drizzle-kit
   generate --custom`) backfilling `hotels.owner_id` from the current `users.hotel_id` for any
   existing row. If the target database has no real data yet, this step is a no-op in practice but
   MUST still exist so the migration sequence is correct for any environment that does.
2. A second `db:generate` after adding `NOT NULL UNIQUE` to `hotels.owner_id` and dropping
   `users.hotel_id` (and its now-unused index) from `src/db/schema/users.ts`.

Both are applied with the ordinary `db:migrate`. Neither is hand-edited past the custom backfill
step, per `apps/api/CLAUDE.md`.

## API surface

| Method           | Path                  | Who                              | Change                                  |
| ---------------- | --------------------- | --------------------------------- | ---------------------------------------- |
| POST             | `/v1/hotels`          | Any caller with no hotel; admin (any owner) | Admin branch is new              |
| GET              | `/v1/hotels`          | Admin only                        | Unchanged                                |
| GET PATCH DELETE | `/v1/hotels/{id\|me}` | The owner, or admin                | PATCH gains optional owner reassignment  |
| GET              | `/v1/users`           | Admin only                        | Unchanged                                |
| GET              | `/v1/users/{id}`      | Admin only                        | **New**                                  |
| POST             | `/v1/users`           | Admin only                        | **New**                                  |
| PATCH            | `/v1/users/{id}`      | Admin only                        | **New**                                  |
| DELETE           | `/v1/users/{id}`      | Admin only                        | **New**                                  |
| *(removed)*      | `/v1/hotels/{id\|me}/rooms*` | —                           | Deleted entirely                         |

`/v1/hotels/{id|me}` stays exactly the nested, permission-gated tree from `0002` — no separate
`/admin` surface, per "one tree serves everyone."

## Permission map

`apps/api/src/utils/auth.ts`'s `LIST_ALL_USERS` is renamed `MANAGE_ANY_USER` and now gates every
`/v1/users` route (list, get-one, create, edit, delete), mirroring `MANAGE_ANY_HOTEL`'s scope over
the hotels tree. `ROLE_PERMISSIONS.admin` becomes `[MANAGE_ANY_HOTEL, MANAGE_ANY_USER]`.

## Hotels: what's new

`hotelBodySchema` gains an optional `ownerId` (uuid). `POST /v1/hotels`'s handler:

- Caller has `MANAGE_ANY_HOTEL` (admin): `ownerId` is **required** in the body — a new
  `OwnerRequired` (400) error if missing. The hotel is inserted with that `owner_id`.
- Caller does not: `ownerId` present in the body is rejected (`PermissionRequired`, 403) rather than
  silently ignored — a client-supplied field this caller has no right to set is an error, not a
  no-op. The hotel is inserted with `owner_id = request.user.id`, as today.

`createOwnHotel` (`hotels.service.ts`) is replaced by a plain insert — no transaction, no claim, no
`HotelAlreadyOwned` race, because a second insert with the same `owner_id` is now a **database**
conflict, not an application-level one:

- `owner_id` unique violation → `HotelAlreadyOwned` (409, unchanged error, new cause).
- `owner_id` foreign-key violation (no such user) → new `UserNotFound` (404) error, translated via
  `isConstraintViolation`, matching the existing pattern for `RoomNumberTaken` etc.

`PATCH /v1/hotels/{id|me}` gains the same optional `ownerId` field (admin-only, same
`PermissionRequired` rule for a non-admin attempting to set it), for reassigning a hotel to a
different owner. Reuses the same two constraint-violation translations.

`DELETE /v1/hotels/{id|me}` no longer touches the `users` table at all — the FK ran the other way
now, so a hotel's deletion has no effect on any user row (`deleteOwnHotel`'s comment about "nulls
the owner's `hotel_id`" is deleted along with the code it describes).

`hotelResponseSchema` gains `ownerId` (uuid) — visible to the owner (their own id) and to admin (any
hotel's owner), no privacy concern either way.

## Users: new CRUD surface

Following the route/schema/service pattern `apps/api/CLAUDE.md` currently points at
`src/routes/rooms/` for (that file is being deleted in this same change — see "Documentation to
update"):

- **`accountSchema`/`AccountSummary`** keeps its `hotelId` field (uuid or null) — unchanged shape —
  but it's now **computed**, via a `LEFT JOIN hotels ON hotels.owner_id = users.id`, not a stored
  column. `findAllUsers` gains that join; the new `findUserById` (backing `GET /v1/users/{id}`) does
  the same.
- **`POST /v1/users`** (new `userCreateBodySchema`): `email`, `name`, `password`, `role` — the same
  three fields `registerBodySchema` validates, plus `role` (an admin sets it explicitly; there's no
  default). This is the only HTTP path that can create an `admin` account other than
  `pnpm run db:seed` — see "Documentation to update". No hotel field: a user is created bare, and a
  hotel is a separate `POST /v1/hotels` call with that user's id as `ownerId`, exactly like the
  existing self-service flow. Password is hashed with the existing `hashPassword`. Email conflict
  reuses `EmailAlreadyRegistered` (409).
- **`GET /v1/users/{id}`**: 404s as `UserNotFound` (new error, shared with the hotel-creation case
  above) if the id doesn't exist.
- **`PATCH /v1/users/{id}`** (new `userUpdateBodySchema`, all fields optional): `email`, `name`,
  `role`, `password`. A provided `password` is re-hashed; an absent one leaves the stored hash
  untouched. `role` MAY be changed to or from `admin` — this is the only HTTP path that can promote
  or demote an admin.
- **`DELETE /v1/users/{id}`**: 404s as `UserNotFound` if absent; deletes the row, which now cascades
  to that user's owned hotel via `ON DELETE CASCADE` (see Data Model). No confirmation step beyond
  whatever the UI adds — the API itself does what it's told, matching every other delete in this
  API.

No self-account guard: an admin can edit or delete their own account like any other, including
demoting themselves out of the role entirely. This follows directly from "admin should be allowed
to do anything, no exceptions" — stated as the explicit requirement during the interview, not a
gap. The one recovery path if every admin account is gone is the same one that exists today:
`pnpm run db:seed`.

## Auth/session ripple

`packages/schemas`' `Session` type is unchanged — `hotelId: uuid | null` stays exactly the same
shape. Only its *source* changes, server-side:

- `authenticate()` (`apps/api/src/utils/auth.ts`) currently selects `hotel_id` as a plain column
  into `AuthenticatedUser`. It instead gains a `LEFT JOIN hotels ON hotels.owner_id = users.id`,
  selecting `hotels.id AS hotel_id`. Every downstream reader of `request.user.hotelId` — `scope.ts`,
  session responses — needs no change, because the field still means the same thing.
- `scope.ts`'s `resolveHotelScope` for the `me` literal already reads `request.user.hotelId`; since
  `authenticate()` now populates that from the join, this needs no separate change.
- `registerUser`/`authenticateUser` (`auth.service.ts`) currently return a full `users` row and rely
  on it carrying `hotel_id`. Register's caller has no hotel yet by construction (`hotelId: null`,
  no query needed). Login's caller might, so `authenticateUser` needs the same join `authenticate()`
  uses, and `toSessionResponse` (`auth.routes.ts`) takes the resolved `hotelId` as an explicit
  parameter rather than reading it off the `User` row (which no longer carries the field at all).

## Errors

New: `OwnerRequired` (400), `UserNotFound` (404). Reused as-is: `HotelAlreadyOwned`,
`EmailAlreadyRegistered`, `PermissionRequired`. Removed: `RoomNotFound`, `RoomNumberTaken`
(`errors.ts`), and `AdminCannotOwnHotel` — the rule it enforced no longer exists.

## Web: `AdminPage`

Replaces the current placeholder (`RoleLandingPage` shared with `DashboardPage`) with a real page:
two sections, Hotels and Users, each a table (new shadcn `table` primitive) listing that resource
with row actions (View, Edit, Delete) and a Create button opening a form (shadcn `dialog` or
`sheet`, matching whichever primitive `components.json`'s `base-nova` style already favors for a
form surface — decide in planning, not this spec). Each resource's create/edit form fields match
its API body schema above. Delete asks for confirmation before calling the API (client-side only;
the API itself performs the delete unconditionally, per "Users: new CRUD surface" above).

Exact component breakdown, routing within `/admin`, and test list are planning-phase work, not
specified here — the API contract above is what the UI is built against.

## Documentation to update

`apps/api/CLAUDE.md` states three things this spec makes false, and MUST be edited in the same
change, not left to rot:

1. "When touching authentication" → "There is no HTTP path to the `admin` role... The column
   default and `pnpm run db:seed` are the only two writers." Becomes: `POST /v1/users` and
   `PATCH /v1/users/{id}`, by an existing admin, are HTTP paths to the role now; `db:seed` remains
   the only *self-service* path (bootstrapping the first admin with no admin yet to call the API).
2. "When scoping a route to a hotel" → "Only two routes are not hotel-scoped... `GET /v1/hotels`
   (`MANAGE_ANY_HOTEL`) and `GET /v1/users` (`LIST_ALL_USERS`)." Becomes the full `/v1/users` list
   above, and `LIST_ALL_USERS` becomes `MANAGE_ANY_USER` throughout.
3. "When adding a route or resource" → "Follow `src/routes/rooms/` as the template." Rooms is
   deleted in this change; point at `src/routes/users/` instead, once it exists.
4. The project map's `src/routes/hotels/` entry ("Everything hotel-scoped mounts beneath
   `/:hotelId`, including `routes/rooms/`") loses the rooms mention.
5. "When changing the schema or writing a migration"'s two rooms-specific bullets (`rooms.hotel_id`
   cascade, room-number uniqueness) are deleted; nothing replaces them since no unique-per-parent
   constraint exists elsewhere yet.

## Testing strategy

`apps/api`: delete `tests/routes/rooms/`. New `tests/routes/users/users.test.ts` covering create,
get-one, edit (including a role change), delete (including the hotel cascade), and the 404/409/403
edges above. `tests/routes/hotels/hotels.test.ts` gains cases for admin-create-with-owner (missing
`ownerId` → 400, unknown `ownerId` → 404, already-owned target → 409, non-admin sending `ownerId` →
403) and owner reassignment via `PATCH`. `tests/utils/auth.test.ts` (or wherever `authenticate()` is
covered) gains a case for the joined `hotelId`.

`apps/web`: new `AdminPage`/table/form component tests once the planning phase settles their shape.

## Boundaries

**Always:** keep the hotel and user CRUD endpoints inside the existing `/v1/hotels` and `/v1/users`
trees — no `/admin`-prefixed route, ever, per the standing architecture rule. Keep every mutating
route's response shape identical for a tenant and an admin caller, per `apps/api/CLAUDE.md`'s "the
shape of a resource MUST NOT differ by who is asking."

**Ask first:** any change to `registerBodySchema` or the self-service `POST /v1/hotels` path (this
spec touches the admin branch only); anything that would make `hotels.owner_id` nullable.

**Never:** add a `rooms`-shaped concept back without a stakeholder conversation confirming
per-room-type pricing is real; add an admin self-account guard (explicitly rejected above); carry
`hotelId` in the session cookie (unchanged rule — read fresh from the database every request).

## Success criteria

1. `grep -rn "rooms" apps/api/src apps/api/tests` (case-insensitive) returns nothing.
2. `pnpm --filter api run {lint,typecheck,format:check,test,build}` passes.
3. A fresh admin-created user (`POST /v1/users`) can log in, and an admin can then create a hotel
   for them via `POST /v1/hotels` with their id as `ownerId`.
4. Deleting a user who owns a hotel also removes that hotel (verified via `GET` on the hotel id
   answering 404 afterward).
5. A non-admin sending `ownerId` on `POST /v1/hotels` gets 403; an admin omitting it gets 400; an
   admin targeting an already-owned user gets 409; an admin targeting a nonexistent user gets 404.
6. `/admin` renders Hotels and Users lists with working create/view/edit/delete for both.
7. `apps/api/CLAUDE.md`'s five stale statements (above) are corrected in the same change.

## Open questions

None blocking. Exact `apps/web` component/file breakdown is deferred to the planning phase.
