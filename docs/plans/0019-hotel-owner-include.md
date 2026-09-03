# Implementation Plan: The hotel owner is an opt-in include (spec 0019)

## Overview

Implements `docs/specs/0019-hotel-owner-include.md`. The hotel response gains `ownerId`, its
embedded `owner` becomes the whole account, and the embed happens only under `?include=owner` —
with the join happening only then too.

Branch: `feat/hotel-owner-include`, cut from the commit that adds spec 0019 to `main`.

## Architecture decisions

- **The shape change and the opt-in are two commits, not one.** They are independent: Task 1 changes
  what an owner looks like, Task 2 changes when there is one. Split this way, a regression in the
  conditional join cannot hide inside a field rename, and Task 1 alone is a complete, shippable
  correction of the `Type.Pick` subset.
- **Each task spans all three packages.** `packages/schemas`, `apps/api` and `apps/web` share one
  response shape, so splitting a shape change by package leaves the workspace failing to typecheck
  between commits. Same reasoning as spec 0017's plan.
- **The include governs the query.** `hotels.service.ts` takes `includeOwner` and builds a different
  statement, rather than joining always and dropping the column on the way out. An `include` that
  costs the same as no `include` is decoration.
- **`request.resolvedHotel` stops carrying the owner.** The scope hook needs existence and scope,
  not a join. The read route re-reads when an owner was asked for, which is the only path that
  needs one.
- **`AccountSummary` is reused, not restated.** `HotelSummary.owner` is `users.schema.ts`'s
  `AccountSummary`, and `toHotelResponse` calls `toAccountResponse`. One mapper produces the account
  shape wherever it appears, so the two cannot drift.
- **Each task is committed before the next begins.**

## Task List

### Phase 1: The owner is the whole account

- [x] Task 1: `ownerId` returns, and the embed becomes `accountSchema`
  - `packages/schemas/src/hotel.ts`: `hotelResponseSchema` gains `ownerId`; `owner` becomes
    `accountSchema` in place of the `Type.Pick`, still required
  - `apps/api/src/routes/hotels/hotels.schema.ts`: `HotelSummary` gains `ownerId`, and its `owner`
    becomes `AccountSummary`; `toHotelResponse` delegates to `toAccountResponse`
  - `apps/api/src/routes/hotels/hotels.service.ts`: the select carries `hotels.ownerId` and the
    owner's `createdAt`/`updatedAt`
  - `apps/api/tests/types.ts`: `HotelResponse` gains `ownerId`; its `owner` becomes
    `AccountResponse`
  - `apps/api/tests/app.test.ts`: the serializer probe's `hotelRow` fixture gains the two columns
  - `apps/api/tests/routes/hotels/hotels.test.ts`: the `MUST NOT carry a bare ownerId` assertion is
    replaced by one that `ownerId` matches `owner.id`, and the embed is asserted against the whole
    account
  - `apps/web/tests/.../HotelsSection/index.test.tsx`: the `hotel()` fixture gains `ownerId` and the
    two owner timestamps
  - **Verify:** `pnpm typecheck && pnpm lint && pnpm test` from the root, all green
  - **Acceptance:** an owner in a hotel response is byte-identical to that account's
    `/v1/users/{id}` body; no password hash on the wire

### Phase 2: The embed becomes opt-in

- [x] Task 2: `?include=owner`, and the join it governs
  - `packages/schemas/src/hotel.ts`: add `HOTEL_INCLUDES`, `hotelQuerySchema`; `owner` becomes
    `Type.Optional`; add `HotelWithOwner`
  - `apps/api/src/routes/hotels/hotels.service.ts`: `selectHotels(database, include)` joins
    `users` only when asked; `findHotelById`, `findAllHotels` take the include itself rather than
    a decoded flag, so `'owner'` is read for its meaning in one place; the write read-backs and
    the scope hook pass `undefined`
  - `apps/api/src/routes/hotels/hotels.routes.ts`: `querystring: hotelQuerySchema` on the two reads;
    `querystring: noQueryParametersSchema` on `POST`, `PATCH` and `DELETE`
  - `apps/api/src/routes/scope.ts`: the cached-row comment is corrected — it carries no owner
  - `apps/web/src/lib/admin-api.ts`: `useHotels()` requests `/hotels?include=owner`, typed
    `HotelWithOwner`
  - `apps/web/src/pages/AdminHotelsPage/...`: `HotelsSection` holds `HotelWithOwner`;
    `HotelFormDialog` keeps `Hotel`, reading `ownerId` in place of the embedded `owner.id`
  - `apps/api/tests/routes/hotels/hotels.test.ts`: default carries `ownerId` and no `owner`;
    `?include=owner` carries the account; `?include=nonsense` is 400; `?include=owner` on `POST`,
    `PATCH` and `DELETE` is 400; `me` and a uuid behave alike
  - `apps/web/tests/.../HotelsSection/index.test.tsx`: the mocked `GET /hotels` asserts the request
    carried `include=owner`
  - **Verify:** `pnpm typecheck && pnpm lint && pnpm test` from the root, all green
  - **Acceptance:** every criterion in spec 0019

### Phase 3: Correct the record

- [x] Task 3: the rules say what the code does
  - `apps/api/CLAUDE.md`: the "response MUST carry what a screen displays" rule keeps its point and
    drops `/v1/hotels` as an example of an unconditional embed; `include` is named as how a screen
    asks for what it renders
  - `docs/specs/0019-hotel-owner-include.md`: `**Status:**` becomes implemented on the branch,
    awaiting review
  - `tasks/plan.md` moves to `docs/plans/0019-hotel-owner-include.md`
  - **Verify:** `pnpm format:check` passes; no file still describes the old contract
