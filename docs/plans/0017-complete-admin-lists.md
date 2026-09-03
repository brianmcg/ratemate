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

- [x] Task 2: one atomic contract change across the three packages
  - written against the wrong starting state: there is no `page.ts` to delete here, since that was
    0016's own work on the abandoned branch. On `main` the envelope lives in
    `apps/api/src/utils/pagination.ts` as `pageResponseSchema`, and is hand-copied in
    `apps/web/src/lib/admin-api.ts` as `Page<T>` — the drift 0016 set out to fix. Both are gone
  - `packages/schemas`: new `list.ts` — `listResponseSchema(item)` and `List<T>`, plus `HotelList`
    and `AccountList` beside their item types
  - `apps/api`: both list routes answer `{ items }`; both services drop the cursor, the `limit + 1`
    and the count, and return every row ordered `(created_at, id)`
  - `apps/web`: `admin-api.ts` drops its `Page<T>` and `?limit=100&includeTotal=true`. Nothing else
    changed: the sections already read `data.items`, and there is no `usePaginatedList` or
    `LoadMore` on this branch to delete
  - **A route taking no parameters MUST still declare that.** Dropping the `querystring` schema does
    not make a route strict, it makes it unchecked — Fastify validates nothing and `?limit=100` is
    answered 200 as though honoured. The eight refusal tests caught this; `noQueryParametersSchema`
    in `utils/query.ts` is the fix
  - tests: the paging cases become "every row is returned", and each collection proves it past 120
    rows — inserted directly, since this is about the size of the answer, not about creating hotels

### Checkpoint: Phase 2

- [x] `pnpm run {typecheck,lint,format:check,test,build}` passes at the root
- [x] Both collections return every row, proved past what the old page size would have cut: 120
      hotels and 121 accounts in one response, where the old default would have answered 50
- [x] `limit`, `cursor`, `offset` and `includeTotal` each answer 400, on both collections
- [x] `grep` finds no `hasMore`, `nextCursor`, `includeTotal` or "Load more" in either app outside
      `utils/keyset.ts` and one stale comment in `openapi.ts`, both of which Task 3 removes

### Phase 3: Remove the dead machinery

- [x] Task 3: delete what nothing calls
  - `apps/api/src/utils/keyset.ts` and `utils/pagination.ts` — the whole of the latter, not half:
    Task 2 took the query schema and the envelope, leaving only the cursor
  - `ERR_INVALID_CURSOR` and the barrel lines that exported them
  - `apps/api/tests/utils/pagination.test.ts`
  - `openapi.ts`'s justification for OpenAPI 3.1 cited `nextCursor` as its example of a nullable
    field. The rule stands — an account's `hotelId` is still one — so only the example changed
  - git keeps all of it; `bookings` is where it comes back

### Checkpoint: Phase 3

- [x] `pnpm run {typecheck,lint,format:check,test,build}` passes at the root
- [x] The diff is deletion only: 195 deletions, and the two insertions are the reworded comment
      above. Lint warnings fall 26 → 23 with the cursor tests
- [x] Nothing imports a deleted name — checked name by name before deleting, and the typecheck
      agrees after

### Phase 4: Correct the record

- [x] Task 4: make the documentation true again
  - `0003-cursor-pagination.md` — superseded for these two collections, retained for `bookings`
  - `0016-admin-list-pagination.md` — withdrawn; implemented on a branch, never merged, with the
    owner embed carried out of it
  - `apps/api/CLAUDE.md` — the keyset, cursor and `limit + 1` rules replaced by what a list endpoint
    does now, plus the `noQueryParametersSchema` rule Task 2 turned up. The `precision: 3` entry
    keeps its rule and loses only its cursor rationale — a Date still cannot hold more, and
    migration 0008's `ACCESS EXCLUSIVE` warning still stands. Also the project map's `utils` list,
    the `useDefaults` rationale (it pointed at `paginationQuerySchema`'s `limit`), the scope rule's
    "including the pagination count", and the OpenAPI 3.1 justification's `nextCursor` example
  - `packages/schemas/CLAUDE.md` — gains `src/list.ts`

### Checkpoint: Phase 4

- [x] No `CLAUDE.md` describes machinery that no longer exists — grepped for every removed name
- [x] No spec's `**Status:**` line contradicts the code

### Phase 5: Verification

- [x] Task 5: full sweep against spec 0017
  - re-checked every success criterion, including the owner picker — a new screen test seeds 120
    accounts and finds the 120th in the dropdown, proving it past what the old `?limit=100` would
    have held, not just that it renders something
  - confirmed `apps/api`'s suite asserts no cursor behaviour: the word survives only inside the two
    refusal tests' parameter lists (`cursor=abc`, proving it is rejected)
  - updated the spec's `**Status:**` line

### Phase 6: The account response drops `hotelId`

- [x] Task 6: `accountSchema` loses `hotelId`, the Users table loses its Hotel column, and the
      Users page stops fetching hotels
  - `packages/schemas/src/account.ts`: `accountSchema` loses `hotelId`. **Not** `sessionResponseSchema`
    in `session.ts` — it declares its own `hotelId` independently, and is what `/v1/auth/me`, login
    and register answer with, unrelated to `/v1/users`. That field is untouched
  - `apps/api/src/routes/users/users.schema.ts`: `AccountSummary` loses `hotelId`
  - `apps/api/src/routes/users/users.service.ts`: `accountColumns` loses `hotelId: hotels.id`, and
    with it the only reason `findAllUsers`/`findUserById` joined `hotels` at all — the join goes.
    Caught mid-edit: dropping the join by dropping `select(accountColumns)` back to a bare `select()`
    would have also dropped the field-by-field selection itself, which was never only about
    `hotelId` — it is what keeps `passwordHash` from being read out of the database at all, a second
    layer behind the response schema already keeping it off the wire. Restored `accountColumns`
    without the join, and applied it to `createUser`'s and `updateUser`'s `.returning()` too, so all
    four functions share one column list and none of them selects a password hash
  - `updateUser` re-read via `findUserById` because `.returning()` could not carry the join; with no
    join left it returns its own `.returning(accountColumns)` directly. Measured against the real
    database with drizzle's logger: one statement, not two, and `password_hash` is not in it
  - `request.user.hotelId` (`AuthenticatedUser` in `utils/auth.ts`) and `scope.ts`'s use of it for
    `ownsById` are untouched — that is the caller's own identity, read for authorization on every
    request, not the `/v1/users` response
  - `apps/web`: `UsersSection` drops the Hotel column, the `hotelName` helper, and the `useHotels()`
    call — nothing else in the section used it. `admin.users.columns.hotel` (i18n) goes
  - Tests: `apps/api/tests/types.ts`'s `AccountResponse` loses `hotelId`; the `hotelId` assertions in
    `users.test.ts` and `app.test.ts`'s fixture become a positive assertion that the field is gone.
    The web test drops its `/hotels` mock entirely — `tests/setup.ts` runs MSW with
    `onUnhandledRequest: 'error'`, so `UsersSection` calling it again fails the suite on its own

### Checkpoint: Phase 6

- [x] `pnpm run {typecheck,lint,format:check,test,build}` passes at the root
- [x] `hotelId` appears nowhere in an account response; `sessionResponseSchema`'s own `hotelId` is
      unchanged, proven by the untouched `logging back in still reports the hotel owned` test
- [x] The Users table has no Hotel column — asserted directly in the screen test
- [x] The Users screen's test suite never mocks `GET /v1/hotels`, and still passes (39 tests, was 40:
      two hotel-specific tests collapsed into the one column-absence assertion)
- [x] `findAllUsers`/`findUserById` no longer join `hotels`; `updateUser` makes one query, not two —
      measured, not inferred, with drizzle's logger against the real test database

### Checkpoint: Complete

- [x] `pnpm run {typecheck,lint,format:check,test,build}` passes at the root
- [x] Every success criterion in `docs/specs/0017-complete-admin-lists.md` is met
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
