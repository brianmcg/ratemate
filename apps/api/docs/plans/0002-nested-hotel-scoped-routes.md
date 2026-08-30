# Implementation Plan: Nested hotel-scoped routes

**Spec:** `docs/specs/0002-nested-hotel-scoped-routes.md`
**Status:** complete. All six tasks landed on `feat/auth-and-tenancy`; Checkpoint C passed 2026-08-29.

## Overview

Six tasks. The suite is green after every one, and no two route surfaces for the same resource
exist at the end of a task. The handlers are already shared, so this is almost entirely a
change of mounting and of URLs.

## Architecture decisions

- **Task 1 is tests only, and it is what makes the rest cheap.** Every suite creates its hotels
  by posting to `/v1/hotel`. Extracting that into one helper first means the URL change lands
  in a single place rather than in three test files three times.
- **Each task deletes the old mount it replaces.** Leaving both surfaces up "until the end"
  would let a test pass against the wrong one, which is the failure mode this plan most needs
  to avoid.
- **The resolver is proven before anything depends on it.** Task 2 exercises it through probe
  routes registered inside the test file, the same technique used to land `authenticate`
  without converting a single real route.
- **Deny-by-default is a test, not a comment.** Task 2 asserts a caller matching no branch is
  refused, so the terminal `throw` cannot be deleted silently.

## Dependency graph

```text
T1 test helper (tests only)
     │
T2 resolveScope + param union ── proven on probe routes
     │
     ├── T3 /v1/hotels/{id|me}        deletes /v1/hotel
     │        │
     │        └── T4 rooms under the subtree   deletes /v1/rooms, tenantScoped
     │                 │
     │                 └── T5 /v1/users + GET /v1/hotels   deletes routes/admin/
     │                          │
     └────────────────────────── T6 docs, archive the plan
```

---

## Phase 1: Enabling

### Task 1: Extract a shared createHotel test helper

**Description:** Three suites build a hotel by posting to `/v1/hotel` with their own inline
helper. Centralise it so the URL change in Task 3 is one edit.

**Acceptance criteria:**

- [ ] `src/test/helpers.ts` exports `createHotel(app, auth, name?)` returning the hotel.
- [ ] `hotel.test.ts`, `rooms.test.ts` and `admin.test.ts` use it instead of a local copy.
- [ ] No production file changes.

**Verification:**

- [ ] `yarn test` green, 163 tests, no count change.
- [ ] `/v1/hotel` appears only in `src/test/helpers.ts` and in `hotel.test.ts`, the suite that
      tests that route. **Corrected during T1:** the original wording said "only the helper",
      which was wrong. A suite testing a route SHOULD state its URL explicitly, or it tests the
      helper instead. Only incidental uses in other suites belong behind a helper.

**Dependencies:** None.

**Files:** `src/test/helpers.ts`, `src/routes/hotel/hotel.test.ts`,
`src/routes/rooms/rooms.test.ts`, `src/routes/admin/admin.test.ts`

**Scope:** S

---

## Phase 2: The resolver

### Task 2: resolveScope, deny by default

**Description:** The single place that decides which hotel a request may touch. Registered on
nothing yet.

**Acceptance criteria:**

- [ ] `me` resolves to the caller's own hotel; 403 when they have none, including for the admin.
- [ ] An admin resolves any uuid, and 404s a hotel that does not exist.
- [ ] An owner resolves their own uuid.
- [ ] Any other caller is refused **404**, by a terminal throw rather than a negated condition.
- [ ] The param schema is `z.union([z.literal('me'), z.uuid()])`.

**Verification:**

- [ ] Unit tests through probe routes in the test file, covering all five branches above.
- [ ] A test asserting a caller matching no branch is refused, so the terminal deny cannot be
      removed without a failure.
- [ ] `yarn test` green. No existing route behaves differently.

**Dependencies:** T1.

**Files:** `src/routes/scope.ts`, `src/routes/scope.test.ts`

**Scope:** M

### Checkpoint A — the resolver

- [ ] All five gates pass.
- [ ] Every branch of the resolver has a test, including the deny.
- [ ] No route surface has changed. Review before mounting anything on it.

---

## Phase 3: The tree

### Task 3: Mount /v1/hotels/{hotelId|me}

**Description:** The hotel resource moves under the nested tree. `/v1/hotel` is deleted in the
same task, so only one surface exists at any point.

**Acceptance criteria:**

- [ ] `POST /v1/hotels` creates, and still refuses a caller who already has one (409).
- [ ] `GET PATCH DELETE /v1/hotels/{hotelId|me}` act on the resolved hotel.
- [ ] A tenant naming another hotel's uuid answers **404**.
- [ ] `/v1/hotel` no longer exists.
- [ ] The subtree hook is registered once; no route repeats the authorization.

**Verification:**

- [ ] `hotel.test.ts` migrated to the new URLs, including the `me` and own-uuid forms.
- [ ] A test that a tenant using another hotel's uuid gets 404 on each of GET, PATCH, DELETE.
- [ ] `yarn test` green.

**Dependencies:** T2.

**Files:** `src/routes/hotels/*` (renamed from `hotel/`), `src/app.ts`, `src/routes/index.ts`,
`src/routes/hotels/hotel.test.ts`

**Scope:** M

### Task 4: Mount rooms under the subtree

**Description:** Rooms are registered **once**, inheriting the subtree's authorization.
`/v1/rooms` and `tenantScoped` are deleted.

**Acceptance criteria:**

- [ ] `GET POST /v1/hotels/{hotelId|me}/rooms` and `GET PATCH DELETE .../rooms/{id}`.
- [ ] Rooms appear in exactly one `register(` call in the codebase.
- [ ] `/v1/rooms` no longer exists; `tenantScoped` and `scopeFromSession` are gone.
- [ ] A tenant reaching another hotel's room answers 404 on every verb.

**Verification:**

- [ ] `rooms.test.ts` migrated, keeping every cross-tenant assertion.
- [ ] `grep -c "roomRoutes" src/app.ts src/routes/**/*.routes.ts` shows a single registration.
- [ ] `yarn test` green.

**Dependencies:** T3.

**Files:** `src/routes/rooms/rooms.routes.ts`, `src/routes/hotels/hotels.routes.ts`,
`src/routes/scope.ts`, `src/app.ts`, `src/routes/rooms/rooms.test.ts`

**Scope:** M

### Checkpoint B — the tenant surface

- [ ] All five gates pass.
- [ ] Spec criteria 3, 4 and 5 hold: one registration, and 404 for another hotel's rooms and
      for another hotel itself.
- [ ] Cross-tenant access re-checked against a running server, not only through `inject()`.

---

## Phase 4: What is left of admin

### Task 5: /v1/users and the hotel listing, then delete routes/admin

**Description:** Two genuinely operator-only routes survive. They move to their own modules and
the admin directory goes.

**Acceptance criteria:**

- [ ] `GET /v1/users` lists accounts, admin only, still without a password hash.
- [ ] `GET /v1/hotels` lists every hotel, admin only.
- [ ] `src/routes/admin/` does not exist.
- [ ] A non-admin gets 403 on both; anonymous gets 401.

**Verification:**

- [ ] `admin.test.ts` split into the suites that now own those routes; no coverage dropped.
- [ ] `grep -rn "routes/admin" src` returns nothing — spec criterion 2.
- [ ] `yarn test` green.

**Dependencies:** T4.

**Files:** `src/routes/users/*`, `src/routes/hotels/hotels.routes.ts`, `src/routes/index.ts`,
`src/app.ts`, `src/routes/admin/` (deleted)

**Scope:** M

### Task 6: Update the conventions and archive the plan

**Description:** CLAUDE.md still describes two surfaces, `tenantScoped`, and a two-line
registration recipe. All three are wrong after Task 4.

**Acceptance criteria:**

- [ ] The scoping section describes one tree, `me`, and the single resolver.
- [ ] The two-line recipe is replaced by the one-line one.
- [ ] The project map drops `routes/admin/` and adds `routes/hotels/`, `routes/users/`.
- [ ] `tasks/plan.md` moves to `docs/plans/0002-nested-hotel-scoped-routes.md`.

**Verification:**

- [ ] `yarn format:check` and `yarn lint` pass. XO lints markdown; every fence needs a language.
- [ ] No instruction in CLAUDE.md describes a surface that no longer exists.

**Dependencies:** T5.

**Files:** `CLAUDE.md`, `tasks/plan.md`

**Scope:** XS

### Checkpoint C — complete

- [ ] All five gates pass, and every suite passes alone.
- [ ] All seven spec success criteria hold.
- [ ] Adding a hotel-scoped resource is one registration, demonstrated by rooms.

---

## Risks and mitigations

| Risk                                                          | Impact | Mitigation                                                                                         |
| ------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------- |
| One resolver becomes load-bearing for all tenancy             | High   | T2 tests every branch including the deny, before any route depends on it.                          |
| A test passes against a surface that should have been deleted | High   | Each task deletes the old mount in the same commit that adds the new one.                          |
| Cross-tenant coverage is weakened while URLs are rewritten    | High   | Migrating a suite MUST keep every cross-tenant assertion; Checkpoint B re-checks against a server. |
| Every URL changes at once                                     | Medium | T1 centralises hotel creation in tests first, so most of the churn is one helper.                  |
| `me` collides with a future hotel id                          | Low    | Ids are uuids; `me` cannot be one. The union schema makes the distinction explicit.                |

## Open questions

None blocking. Carried from the spec: a future hotel-level read-only role becomes a fourth
branch in the resolver, and the terminal deny means it fails closed until written.

## Deviations from this plan, as built

- **`roomRoutes` stopped taking a resolver entirely.** The plan assumed it would keep the
  `xRoutes(resolveScope)` shape. Mounting it inside the subtree meant the hook had already
  resolved and authorized the hotel, so the parameter had nothing left to vary. `tenantScoped`,
  `scopeFromSession` and `ResolveHotelScope` all retired with it.
- **Task 1's acceptance criterion was wrong and was corrected in place.** It demanded the
  hotel URL appear only in the helper. A suite that tests a route SHOULD state its URL, or it
  tests the helper instead.
- **`admin.test.ts` became `hotels.operator-traversal.test.ts` rather than splitting three ways.** Every
  route it covers now lives under `/v1/hotels`, so it belongs with that tree. Only its three
  account tests moved, to `users.test.ts`.
- **One test was dropped and one added.** The dropped one asserted `POST /v1/admin/hotels`
  answered 404, a route that never existed. It is superseded by a test for the hole that was
  actually there.
- **A pre-existing security hole was fixed in Task 5.** `POST /v1/hotel` only ever checked
  authentication, so the administrator could create and claim a hotel, breaking the invariant
  `me` rests on. Not introduced by this work; exposed by looking for it.
