# Implementation Plan: Hotel Setup on the Dashboard (spec 0014)

## Overview

Implements `docs/specs/0014-hotel-setup-dashboard.md`: `DashboardPage.tsx` stops rendering a static
placeholder for every `user`-role account and instead branches on `session.hotelId` — a first-login
account with no hotel gets a one-field "name your hotel" form; an account that already owns one goes
straight to a placeholder titled with the hotel's name. No `apps/api` changes; `POST /v1/hotels` and
`GET /v1/hotels/me` already do everything this needs. Branch: `feat/hotel-setup-dashboard`, cut from
the commit that added the spec, created right before Task 1 starts.

## Architecture decisions

Restated from the spec, since they drive task ordering:

- **Returning-user path before first-login path.** The returning-user branch (`RoleLandingPage` gains
  an optional body, `DashboardPage` fetches `GET /hotels/me` when `hotelId` is set) touches less
  surface and has no form/mutation/cache-write risk. Building it first means `DashboardPage`'s
  branching structure exists before the riskier mutation path is added to it.
- **Session cache is written directly, not invalidated.** `useCreateMyHotel`'s `onSuccess` merges the
  new `hotelId` into the cached `['session']` query via `setQueryData` rather than
  `invalidateQueries`, because `auth-context.tsx` sets that query's `staleTime: Infinity` — nothing
  else will ever refetch it, so an invalidate would leave `hotelId` stale until next login.
- **No API work.** Both endpoints this needs already exist and behave correctly
  (`apps/api/src/routes/hotels/hotels.routes.ts`); verified by reading the route/scope code during
  spec-writing, not assumed.

## Branch

`feat/hotel-setup-dashboard`, from the commit that adds `docs/specs/0014-hotel-setup-dashboard.md`.
Create it immediately before Task 1's implementation begins.

## Task List

### Phase 1: Returning-user path

- [ ] Task 1: `RoleLandingPage` body prop + `useMyHotel` + wire the "has a hotel" branch

### Checkpoint: Phase 1
- [ ] `pnpm --filter web run {lint,typecheck,format:check,test}` passes
- [ ] A seeded `user`-role account with a hotel sees the placeholder titled with that hotel's name,
      body "Under construction", when visiting `/dashboard`
- [ ] `AdminPage.tsx` renders unchanged (still title-only, no body)

### Phase 2: First-login path

- [ ] Task 2: `CreateHotelForm` + `useCreateMyHotel` + wire the "no hotel" branch

### Checkpoint: Complete
- [ ] `pnpm --filter web run {lint,typecheck,format:check,test,build}` passes
- [ ] A seeded `user`-role account with no hotel sees the one-field form, submits a name, and lands
      on the placeholder with that name as the title — no reload, no second login
- [ ] Every success criterion in `docs/specs/0014-hotel-setup-dashboard.md` is met
- [ ] Ready for the human to review the branch

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| `setQueryData` on `['session']` drifts from the real `Session` shape (e.g. a future field added to `Session` that this merge doesn't preserve) | Low — a spread merge preserves unknown fields | Use `{ ...old, hotelId: hotel.id }`, never reconstruct the object field-by-field |
| Two tabs both create a hotel for the same account (unique constraint on `hotels.owner_id`) | Low | `apps/api` already answers `ERR_HOTEL_ALREADY_OWNED`; Task 2's error handling surfaces it inline rather than crashing |

## Open Questions

None — spec 0014 has none outstanding.
