# Todo: Admin foundation (spec 0013)

Full task detail, acceptance criteria, and verification steps live in `tasks/plan.md`. This file is
the checklist `/build` and similar tooling track against.

## Phase 1: Foundation

- [x] Task 1: Rename `LIST_ALL_USERS` to `MANAGE_ANY_USER`
- [x] Task 2: Delete Rooms — API code
- [x] Task 3: Delete Rooms — tests and documentation
- [ ] Task 4: Migration 1/2 — add `hotels.owner_id` (nullable) and backfill
- [ ] Task 5: Migration 2/2 — constrain `hotels.owner_id`, drop `users.hotel_id`

### Checkpoint: Foundation
- [ ] `pnpm --filter api run {lint,typecheck,format:check,test,build}` passes
- [ ] `pnpm --filter api run db:migrate` applies cleanly against a fresh database
- [ ] `grep -rn "rooms" apps/api/src apps/api/tests` (case-insensitive) returns nothing
- [ ] Review with human before proceeding

## Phase 2: Hotels

- [ ] Task 6: Auth/session `hotelId` becomes a join, not a column
- [ ] Task 7: Admin can create and reassign hotels by owner

### Checkpoint: Hotels
- [ ] `pnpm --filter api run {lint,typecheck,format:check,test,build}` passes
- [ ] Login, `/auth/me`, and register all report the correct `hotelId`
- [ ] An admin can create a hotel for another user, and reassign an existing hotel's owner

## Phase 3: Users API

- [ ] Task 8: Users CRUD — schema, service, routes

### Checkpoint: Users API
- [ ] `pnpm --filter api run {lint,typecheck,format:check,test,build}` passes
- [ ] Admin can create, view, edit (including role), and delete a user via the API
- [ ] Deleting a user who owns a hotel also deletes that hotel

## Phase 4: Admin UI

- [ ] Task 9: Shared list/form primitives + Hotels CRUD UI
- [ ] Task 10: Users CRUD UI

### Checkpoint: Complete
- [ ] `pnpm --filter web run {lint,typecheck,format:check,test,build}` passes
- [ ] `/admin` lists Hotels and Users, each with working create/view/edit/delete
- [ ] Every success criterion in `docs/specs/0013-admin-foundation.md` is met
- [ ] Ready for the human to review the branch
