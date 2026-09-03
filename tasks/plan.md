# Implementation Plan: Complete lists (spec 0017)

## Overview

Implements `docs/specs/0017-complete-admin-lists.md`. `/v1/hotels` and `/v1/users` stop paginating
and answer with the whole collection; the two admin screens stop having a partial view to reason
about. Most of this is deletion.

It also carries forward the one piece of `feat/admin-list-pagination` that was never about paging:
the owner embedded in the hotel response. That branch is abandoned, not merged.

Branch: `feat/complete-admin-lists`, cut from `12faf80`, the commit that adds spec 0017 to `main`.

## Architecture decisions

- **The owner embed lands first, on its own.** It is independent of pagination and is the only part
  of the abandoned branch that survives. Landing it separately keeps it reviewable as the fix it is,
  rather than buried inside a large deletion.
- **The shape change is one commit, not three.** `packages/schemas`, `apps/api` and `apps/web` share
  one response shape. Changing it in stages leaves the workspace failing to typecheck between
  commits, which no checkpoint here would accept. It is one coherent change and mostly subtraction.
- **Dead machinery is deleted after, not during.** Once nothing calls the cursor and keyset helpers,
  removing them is a purely subtractive commit that cannot alter behaviour — so a regression in
  Task 2 cannot hide inside Task 3.
- **The record is corrected in its own commit.** Specs 0003 and 0016 both currently state the
  opposite of what will be true, and `apps/api/CLAUDE.md` carries a page of pagination rules.
- **Each task is committed before the next begins.**

## Task List

### Phase 1: Carry forward the embedded owner

- [x] Task 1: the hotel response embeds its owner
  - re-apply from the abandoned branch's `61184c5`, dropping its 0016 doc edits and the page-shaped
    parts of `tests/types.ts`
  - `hotelResponseSchema` loses `ownerId` and gains
    `owner: Type.Pick(accountSchema, ['id', 'name', 'email', 'role'])`; the write bodies keep
    `ownerId`
  - one inner join in `hotels.service.ts` serves every hotel read; create and update read back,
    since `returning()` cannot carry a join
  - `routes/scope.ts` drops its duplicate lookup and reuses `findHotelById`, so `resolvedHotel`
    already carries the owner
  - `apps/web`: the Owner cell renders `hotel.owner.name`; `HotelFormDialog` reads `hotel.owner.id`

### Checkpoint: Phase 1

- [x] `pnpm run {typecheck,lint,format:check,test,build}` passes at the root
- [x] List, `{id|me}`, create and update all embed the owner; no response carries a bare `ownerId` —
      only `hotelBodySchema` still names one, which is the write side
- [x] The hotels table shows the owner's name, taken from the hotels response. The screen test
      proves the source: the accounts list gives that same id a different name, which MUST NOT appear

### Phase 2: The lists stop paginating

- [ ] Task 2: one atomic contract change across the three packages
  - `packages/schemas`: delete `page.ts`; add `listResponseSchema(item)` and `List<T>`;
    `HotelPage`/`AccountPage` become `HotelList`/`AccountList`
  - `apps/api`: both list routes drop their querystring schema and answer `{ items }`; both services
    drop the cursor, the `limit + 1` and the count
  - `apps/web`: delete `usePaginatedList`, `LoadMore`, their tests and the pagination i18n keys;
    both sections render `items` with no control and no count
  - tests: the paging cases in `hotels.operator-traversal.test.ts` and `users.test.ts` become "every
    row is returned"; a new case asserts `?limit=` is a 400, since the schemas stay strict

### Checkpoint: Phase 2

- [ ] `pnpm run {typecheck,lint,format:check,test,build}` passes at the root
- [ ] Both collections return every row, proved past what the old page size would have cut
- [ ] `limit`, `cursor`, `offset` and `includeTotal` each answer 400
- [ ] `grep` finds no `hasMore`, `nextCursor`, `includeTotal` or "Load more" in either app

### Phase 3: Remove the dead machinery

- [ ] Task 3: delete what nothing calls
  - `apps/api/src/utils/keyset.ts`, the cursor half of `utils/pagination.ts`, `ERR_INVALID_CURSOR`
    and the barrel lines that export them
  - `apps/api/tests/utils/pagination.test.ts`
  - git keeps all of it; `bookings` is where it comes back

### Checkpoint: Phase 3

- [ ] `pnpm run {typecheck,lint,format:check,test,build}` passes at the root
- [ ] The diff is deletion only — no file gains a line of behaviour
- [ ] Nothing imports a deleted name

### Phase 4: Correct the record

- [ ] Task 4: make the documentation true again
  - `0003-cursor-pagination.md` — superseded for these two collections, retained for `bookings`
  - `0016-admin-list-pagination.md` — withdrawn; implemented on a branch, never merged
  - `apps/api/CLAUDE.md` — remove the keyset, cursor, index and `limit + 1` rules and restate what a
    list endpoint does. The `precision: 3` entry KEEPS its rule and loses only its cursor rationale:
    the columns must not change, and migration 0008's `ACCESS EXCLUSIVE` warning still stands
  - `packages/schemas/CLAUDE.md` — `page.ts` becomes the list shape

### Checkpoint: Phase 4

- [ ] No `CLAUDE.md` describes machinery that no longer exists
- [ ] No spec's `**Status:**` line contradicts the code

### Phase 5: Verification

- [ ] Task 5: full sweep against spec 0017
  - re-check every success criterion, including that the owner picker offers every account
  - confirm `apps/api`'s suite asserts no cursor behaviour for these collections and is otherwise
    unchanged
  - update the spec's `**Status:**` line

### Checkpoint: Complete

- [ ] `pnpm run {typecheck,lint,format:check,test,build}` passes at the root
- [ ] Every success criterion in `docs/specs/0017-complete-admin-lists.md` is met
- [ ] Manual browser click-through — deferred to the human, per the standing preference against
      unprompted browser automation
- [ ] Ready for the human to review the branch, and for this plan to move to
      `docs/plans/0017-complete-admin-lists.md`

## Risks and mitigations

| Risk                                                        | Impact                                                                   | Mitigation                                                                                                                                 |
| ----------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| The owner embed is lost with the abandoned branch           | Medium — it is a real fix, and re-deriving it costs a day                | Task 1 lands it first, before anything is deleted; `61184c5` stays reachable in git regardless                                             |
| Task 2 removes a guard along with the paging it belonged to | Medium — a strict-schema or authorization case could disappear unnoticed | The two list routes' non-paging tests (permissions, hostile names, 404s) MUST come through Task 2 untouched, and the checkpoint names them |
| A list grows past what is comfortable to send or render     | Low now, by the spec's own accounting                                    | Named and accepted in 0017's "What this accepts"; the trigger is a measurement, and the answer is search, not paging                       |
