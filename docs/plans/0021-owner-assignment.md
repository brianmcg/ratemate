# Implementation Plan: Assigning a hotel owner (spec 0021)

## Overview

Implements `docs/specs/0021-owner-assignment.md`. `/v1/users` gains `filter[unassigned]`, the hotel
form's owner `Select` becomes a server-searching combobox over eligible accounts, and an owner is
rendered the same way wherever it appears.

Branch: planned as `feat/owner-assignment`, cut from `feat/json-api` — not from `main`, which did
not yet carry 0020's cursor paging, `filter[q]` or document boundary. It was in fact written on
`feat/json-api` itself and landed on `main` with 0020 in one merge; `feat/owner-assignment` names an
earlier commit of that same line. See the spec's status line.

## Architecture decisions

- **The API filter lands first, alone.** It is the only task with no UI in it, it is verifiable on
  its own terms, and every web task consumes it. A defect in the anti-join surfaces against route
  tests rather than through a combobox.
- **The anti-join is `NOT EXISTS`, not a `LEFT JOIN … IS NULL`.** It states the question directly,
  cannot multiply rows, and needs no `DISTINCT` to stay correct if a second hotel per owner ever
  became legal.
- **`OwnerIdentity` lands before the picker consumes it.** Committed with the hotels table, where it
  has a real caller immediately — a shared component with one speculative future caller is not yet
  shared, it is unused.
- **`ownerLabel` is deleted in the picker task, not the presentation task.** The `Select` still
  calls it until then, so removing it earlier would break a screen mid-branch.
- **base-ui filters `items` itself unless told not to.** `filter={null}` is load-bearing: the page
  the server returned is already filtered, and a second client-side pass over it would hide rows
  that matched. Verified against `AriaCombobox.Props` in `@base-ui/react@1.7.0`, where `filter`
  accepts `null` and `items` takes an externally supplied array.
- **The current owner is merged client-side.** Spec 0021 refuses `filter[assignableTo]=<hotelId>`;
  the form already holds `hotel.owner` from `?include=owner`, so the row exists without asking.
- **A fixture that cannot be a real response is a defect, not a shortcut.** Task 4 makes the msw
  helpers refuse to build one, so the class of failure that produced the false-confidence test
  cannot recur silently.
- **Each task is committed before the next begins.**

## Task List

### Phase 1: The eligible set exists on the API

- [x] Task 1: `/v1/users` takes `filter[unassigned]`
  - `packages/schemas/src/account.ts`: `accountFilterQueryProperties` gains
    `'filter[unassigned]': Type.Optional(Type.Boolean({ description: … }))`
  - `apps/api/src/routes/users/users.service.ts`: `AccountFilters` gains `unassigned?: boolean`;
    the predicate is `notExists(select 1 from hotels where hotels.ownerId = users.id)`, ANDed with
    the search and the seek
  - `apps/api/src/routes/users/users.routes.ts`: read `filter[unassigned]` off the query, pass it
    into `paginate`'s filter record and into `findAllUsers`
  - `apps/api/tests/routes/users/users.test.ts`: eligible-only listing; combined with `filter[q]`;
    `false` behaves as unset; a non-boolean is a 400; a cursor minted under `q` alone is refused
    when replayed with `unassigned` added
  - **Verify:** `pnpm --filter api run test`, then `pnpm typecheck && pnpm lint` from the root
  - **Acceptance:** an account owning a hotel never appears under `filter[unassigned]=true`; the two
    filters AND; `filter[unassigned]=maybe` is a 400, not a coercion

### Phase 2: One way to display an owner

- [x] Task 2: `OwnerIdentity`, and the hotels table's Owner column
  - `apps/web/src/components/common/OwnerIdentity.tsx`: email as the primary line, `name · role`
    beneath, from an `Account`
  - `apps/web/src/pages/AdminHotelsPage/components/HotelsSection/index.tsx`: the Owner cell renders
    it in place of `hotel.owner.name`
  - `apps/web/src/i18n/locales/en.json`: nothing new — the component renders stored values, not
    labels
  - `apps/web/tests/.../HotelsSection/index.test.tsx`: the Owner column shows email, name and role
  - **Verify:** `pnpm --filter web run test`, then `pnpm typecheck && pnpm lint`
  - **Acceptance:** the Owner column shows all three facts; the role is the stored value, not a
    translated label

### Phase 3: The picker searches

- [x] Task 3: a combobox over eligible accounts
  - `apps/web/src/components/ui/combobox.tsx`: wraps `@base-ui/react`'s `Combobox`, following the
    existing `select.tsx` wrapper's shape; `filter={null}`; exposes `Empty` for the no-results case
  - `apps/web/src/lib/admin-api.ts`: `useUsers` accepts `unassigned`, carried in the query key and
    the first page's query
  - `apps/web/src/pages/AdminHotelsPage/components/HotelsSection/components/HotelFormDialog.tsx`:
    the `Select` becomes the combobox; the typed term goes through `useDebouncedValue`; the current
    owner is merged in when it matches the term locally (case-insensitive contains over name, email
    or role, with a comment naming the drift risk); options render `OwnerIdentity`; the option list
    follows `links.next` as it scrolls; the empty case renders
    `admin.hotels.form.ownerEmpty`
  - `apps/web/src/pages/AdminHotelsPage/components/HotelsSection/index.tsx`: the owner list is no
    longer fetched here and passed down — the form owns its own query, since it now depends on the
    typed term
  - `apps/web/src/lib/admin-format.ts`: `ownerLabel` deleted along with its uuid fallback
  - `apps/web/src/i18n/locales/en.json`: `admin.hotels.form.ownerEmpty`, `ownerSearchPlaceholder`
  - `apps/web/tests/.../HotelsSection/index.test.tsx`: the false-confidence test is replaced by one
    whose `/v1/users` mock pages the way `apps/api` does — reach an account on page 3 by typing,
    and by scrolling; the current owner is findable by name; an account owning another hotel never
    appears; the empty case states why
  - **Verify:** `pnpm --filter web run test`, then `pnpm typecheck && pnpm lint`
  - **Acceptance:** every eligible account is reachable by typing or scrolling; the trigger never
    shows a uuid; nothing offered can 409 by construction

### Phase 4: Fixtures cannot lie

- [x] Task 4: a mocked collection pages like a real one
  - `apps/web/tests/msw/handlers.ts`: a `mockCollection` helper that slices rows into pages of at
    most `PAGE_SIZE_MAX` and mints a `links.next`, throwing if asked to answer more in one page
  - Remaining fixtures across `apps/web/tests` moved onto it
  - **Verify:** `pnpm test` from the root, whole workspace green
  - **Acceptance:** no fixture answers a collection larger than `PAGE_SIZE_MAX` in one page, and one
    that tried would fail loudly rather than pass

### Phase 5: The record

- [x] Task 5: close the spec out
  - `docs/specs/0021-owner-assignment.md`: `**Status:**` corrected to implemented
  - `apps/api/CLAUDE.md`: `filter[unassigned]` in the filtering rules
  - `apps/web/CLAUDE.md`: the owner picker's client-side merge, and the fixture-paging rule
  - `packages/schemas/CLAUDE.md`: the new filter property
  - `tasks/plan.md` moves to `docs/plans/0021-owner-assignment.md`
  - **Verify:** `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test`
  - **Acceptance:** no spec claims to be awaiting work that has landed

## Risks

- **base-ui's `Combobox` is new to this codebase.** Task 3 is the first use. If its list part cannot
  host a scroll-paged collection cleanly, the fallback is an explicit "Load more" row inside the
  popup — the same control the tables already use, not a different design.
- **Debounce and paging interact.** A term arriving mid-fetch MUST reset the pages rather than
  append to the previous term's. The filters already sit in the query key, so TanStack Query starts
  a new query per term; the risk is only in the merge, which the tests cover.
