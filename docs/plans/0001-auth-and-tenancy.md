# Implementation Plan: Authentication and hotel tenancy

**Spec:** `docs/specs/0001-auth-and-tenancy.md`
**Status:** complete. All fourteen tasks landed on `feat/auth-and-tenancy`; Checkpoint E passed 2026-08-29.

## Overview

Fourteen tasks, ordered so the suite stays green after every one. The work moves the API from
anonymous with a client-supplied `hotelId` to session-authenticated with server-derived scope,
and splits `/v1/hotels` into a tenant surface and an admin surface.

## Architecture decisions

- **`authenticate` is registered per route plugin, never globally.** Registering it once on
  the root instance would 401 every existing room and hotel test in a single task. Attaching
  it as each plugin is converted keeps every task independently verifiable.
- **Task 1 (CASCADE) ships first and alone.** It is the only work touching already-committed
  code, it needs no auth, and it is the highest-risk migration. Fail fast.
- **Password hashing lives in `src/utils/password.ts`, not in the auth service.** The seed
  script hashes too, and it runs outside Fastify. The spec's file list omits this; treat this
  plan as the correction.
- **Test helpers gain `registerUser()` and `loginAs()` returning a cookie and CSRF token.**
  Without them every route test from Task 6 onward repeats the same eight lines.
- **Existing `/v1/hotels` tests are deleted, not migrated, in Task 10.** The routes cease to
  exist. Their coverage is re-established against `/v1/hotel` and `/v1/admin/hotels`.

## Dependency graph

```text
T1 rooms CASCADE ─── independent, ship first
T2 users columns ──┬── T3 password util ──┬── T5 seed
                   │                      │
                   ├── T4 session store ──┴── T6 authenticate + cookie
                   │                              │
                   │                              ├── T7 register
                   │                              ├── T8 login/logout/me
                   │                              └── T9 CSRF
                   │                                     │
                   │                              ┌──────┴──────┐
                   │                              │             │
                   └──────────────────────────── T10 /v1/hotel  T11 /v1/rooms scoped
                                                                │
                                                  T12 admin hotels ── T13 admin rooms+users
                                                                      │
                                                                      T14 docs
```

---

## Phase 1: Schema foundation

### Task 1: Move the rooms foreign key to ON DELETE CASCADE

**Description:** Deleting a hotel deletes its rooms. Reverses the RESTRICT decision made
before ownership existed. Independent of all auth work.

**Acceptance criteria:**

- [ ] `rooms.hotel_id` is `ON DELETE CASCADE` in the schema and in a generated migration.
- [ ] `DELETE /v1/hotels/:id` returns 204 with rooms present, and those rooms are gone.
- [ ] The `restrictViolation` branch and the 409 response are removed from the delete path.
- [ ] `restrictViolation` is removed from `src/utils/db-errors.ts` if nothing else uses it.

**Verification:**

- [ ] `yarn db:generate && yarn db:migrate` applies against the dev database.
- [ ] `yarn test` is green. Two hotels tests change; none are deleted.
- [ ] `docker compose exec -T postgres psql -U user -d postgres -c "\d rooms"` shows CASCADE.

**Dependencies:** None.

**Files:** `src/db/schema/rooms.ts`, `src/db/migrations/*`, `src/routes/hotels/hotels.service.ts`,
`src/routes/hotels/hotels.test.ts`, `CLAUDE.md`

**Scope:** M

### Task 2: Add password_hash, role and hotel_id to users

**Description:** The columns identity needs. No code reads them yet.

**Acceptance criteria:**

- [ ] `password_hash` varchar(256) NOT NULL, `role` varchar(20) NOT NULL default `'user'`,
      `hotel_id` uuid NULL referencing `hotels(id)` `ON DELETE SET NULL`.
- [ ] A check constraint restricts `role` to `'admin'` or `'user'`.
- [ ] There is no unique index on `hotel_id`.
- [ ] `resetState` clears `users` in an order the foreign keys permit.

**Verification:**

- [ ] `yarn db:migrate` applies to the dev database and to a dropped-and-recreated one.
- [ ] `yarn typecheck` and `yarn test` are green.

**Dependencies:** T1.

**Files:** `src/db/schema/users.ts`, `src/db/migrations/*`, `src/test/helpers.ts`

**Scope:** S

### Checkpoint A — schema

- [ ] All five gates pass.
- [ ] Migrations apply cleanly to an empty database.
- [ ] Review before building on the schema.

---

## Phase 2: Identity primitives

### Task 3: Password hashing utility

**Description:** argon2id hash and verify, plus a dummy-verify used when an email is unknown.

**Acceptance criteria:**

- [ ] `hashPassword` and `verifyPassword` wrap `@node-rs/argon2` with its defaults.
- [ ] `verifyDummy()` exists so login can spend comparable time on an unknown email.
- [ ] A hash never appears in a log line.

**Verification:**

- [ ] Unit tests: a correct password verifies, a wrong one does not, two hashes of the same
      input differ (salted).
- [ ] `yarn test --test-name-pattern="password"` passes alone.

**Dependencies:** `@node-rs/argon2` installed. **Ask before installing.**

**Files:** `src/utils/password.ts`, `src/utils/password.test.ts`, `src/utils/index.ts`,
`package.json`

**Scope:** S

### Task 4: Redis session store

**Description:** Create, read, refresh and destroy sessions under a `session:` prefix.

**Acceptance criteria:**

- [ ] `RedisPrefixes` gains `'session'`; `RedisClient` gains only the methods that write it.
- [ ] A session id is 32 random bytes; the record holds `userId` and a CSRF token.
- [ ] TTL is `SESSION_TTL_S`, default 7 days, refreshed on read.
- [ ] `destroySession` removes the key.
- [ ] A Redis failure propagates. `skipOnError` MUST NOT apply here.

**Verification:**

- [ ] Unit tests: round-trip, expiry refresh, destroy, unknown id returns undefined.
- [ ] `resetState` clears `session:*`.

**Dependencies:** T2.

**Files:** `src/utils/redis.ts`, `src/utils/session.ts`, `src/utils/session.test.ts`,
`src/utils/env.ts`, `src/test/helpers.ts`

**Scope:** M

### Task 5: Admin seed script

**Description:** `yarn db:seed` creates the admin from environment variables. Idempotent.

**Acceptance criteria:**

- [ ] Reads `ADMIN_EMAIL` and `ADMIN_PASSWORD`; exits non-zero when either is unset.
- [ ] Creates a `role='admin'` user with `hotel_id` NULL.
- [ ] A second run makes no change and does not reset the password.
- [ ] `.env.example` gains both keys with placeholder values. No real credential is committed.

**Verification:**

- [ ] Run twice; `select count(*) from users where role='admin'` returns 1.
- [ ] Run with `ADMIN_EMAIL` unset; the process exits non-zero.

**Dependencies:** T2, T3.

**Files:** `src/db/seed.ts`, `package.json`, `.env.example`, `src/utils/env.ts`

**Scope:** S

### Checkpoint B — primitives

- [ ] All five gates pass.
- [ ] `yarn db:seed` twice yields one admin.
- [ ] No route behaviour has changed yet.

---

## Phase 3: Authentication

### Task 6: Cookie plugin, authenticate preHandler, request.user

**Description:** The choke point. Reads the session cookie, loads the user, sets
`request.user`. Registered on no routes yet.

**Acceptance criteria:**

- [ ] `@fastify/cookie` registered with `COOKIE_SECRET`.
- [ ] `authenticate` sets `request.user` as `{ id, email, role, hotelId }`, or answers 401.
- [ ] `request.hotelId` is derived from `request.user` and from nothing else.
- [ ] `src/fastify.d.ts` declares `request.user`.
- [ ] `requireHotel` and `requireAdmin` exist and are unit-tested.

**Verification:**

- [ ] A temporary test route with `authenticate` answers 401 without a cookie.
- [ ] `yarn test` green — no existing route is attached to it yet.

**Dependencies:** T4. `@fastify/cookie` installed. **Ask before installing.**

**Files:** `src/utils/auth.ts`, `src/fastify.d.ts`, `src/app.ts`, `src/utils/env.ts`,
`src/utils/auth.test.ts`

**Scope:** M

### Task 7: POST /v1/auth/register

**Description:** Creates a `user` with no hotel and starts a session.

**Acceptance criteria:**

- [ ] 201 with the user, never `passwordHash`.
- [ ] Sets an `httpOnly`, `sameSite=lax`, `path=/` cookie with **no `Domain` attribute**, and
      `secure` under `NODE_ENV=production`.
- [ ] A duplicate email in any casing answers 409, via `lower(email)`.
- [ ] Role is always `user`. A `role` field in the body is rejected by the strict schema.

**Verification:**

- [ ] Tests: success, duplicate casing, weak/short password rejected, `role` injection rejected.
- [ ] `registerUser()` test helper returns the cookie.

**Dependencies:** T3, T6.

**Files:** `src/routes/auth/{auth.schema,auth.service,auth.routes,index}.ts`,
`src/routes/auth/auth.test.ts`, `src/app.ts`, `src/test/helpers.ts`

**Scope:** M

### Task 8: Login, logout and me

**Description:** The rest of the session lifecycle, with a stricter rate limit on login.

**Acceptance criteria:**

- [ ] `POST /v1/auth/login` 200 and sets the cookie; `POST /v1/auth/logout` 204 and deletes
      the Redis key; `GET /v1/auth/me` 200 with the caller, their hotel and the CSRF token.
- [ ] An unknown email and a wrong password return an identical body, and the unknown-email
      path calls `verifyDummy()`.
- [ ] Login has its own rate-limit config, stricter than the global one.

**Verification:**

- [ ] Tests: login success, both failure modes identical, logout then a request answers 401,
      repeated failures answer 429 before the global limit would fire.
- [ ] The login suite passes alone — the limiter's state is shared.

**Dependencies:** T7.

**Files:** `src/routes/auth/*`, `src/utils/rate-limit.ts`, `src/routes/auth/auth.test.ts`

**Scope:** M

### Task 9: CSRF synchroniser token

**Description:** `requireCsrf` on POST, PATCH and DELETE, comparing `X-CSRF-Token` to the
session's value.

**Acceptance criteria:**

- [ ] The token is generated with the session and returned by login and `me`.
- [ ] Register and login are exempt; there is no session to protect.
- [ ] A missing token, and another session's token, both answer 403.

**Verification:**

- [ ] Tests for both rejection cases and the happy path.
- [ ] `loginAs()` helper returns cookie and token together.

**Dependencies:** T8.

**Files:** `src/utils/auth.ts`, `src/utils/session.ts`, `src/routes/auth/auth.routes.ts`,
`src/routes/auth/auth.test.ts`, `src/test/helpers.ts`

**Scope:** M

### Checkpoint C — authentication

- [ ] All five gates pass.
- [ ] Register, login, me, logout work end to end with CSRF.
- [ ] Rooms and hotels are still anonymous and still green. Review before converting them.

---

## Phase 4: Tenant surface

### Task 10: Replace /v1/hotels with /v1/hotel

**Description:** The caller's own hotel, addressed with no id. Deletes `src/routes/hotels/`.

**Acceptance criteria:**

- [ ] `POST /v1/hotel` 201, and 409 when `hotel_id` is already set.
- [ ] `GET`, `PATCH`, `DELETE /v1/hotel` act on the caller's own hotel.
- [ ] `DELETE` cascades rooms and leaves the caller's `hotel_id` NULL, free to create again.
- [ ] `/v1/hotels` no longer exists; a request answers 404.
- [ ] No handler reads a hotel id from body, query or params.

**Verification:**

- [ ] Tests: create, second-create 409, rename, delete-then-recreate, 403 without a hotel,
      401 anonymous.
- [ ] `src/routes/hotels/` is deleted, including its test file.

**Dependencies:** T9.

**Files:** `src/routes/hotel/*`, `src/app.ts`, `src/routes/index.ts`,
`src/routes/hotels/` (deleted), `src/test/types.ts`

**Scope:** L — split if it runs long: 10a create and read, 10b rename and delete.

### Task 11: Scope rooms to the caller's hotel

**Description:** Remove `hotelId` from the body and the query. Scope from identity.

**Acceptance criteria:**

- [ ] `hotelId` is absent from `roomBodySchema` and `roomListQuerySchema`; the strict schema
      rejects it.
- [ ] Every query filters on `request.hotelId`, including the pagination total.
- [ ] Another hotel's room answers **404** on GET, PATCH and DELETE.
- [ ] The `foreignKeyViolation` 404 branch is removed — a hotel id can no longer be supplied.

**Verification:**

- [ ] Tests: cross-tenant read, update and delete all 404; two hotels may each hold room 101;
      401 anonymous; 403 with no hotel.
- [ ] `grep -rn "hotelId" src/routes/rooms` shows no read from body, query or params.

**Dependencies:** T10.

**Files:** `src/routes/rooms/{rooms.schema,rooms.service,rooms.routes,rooms.test}.ts`,
`src/test/types.ts`

**Scope:** M

### Checkpoint D — tenant surface

- [ ] All five gates pass.
- [ ] A registered user creates a hotel, adds rooms, and cannot see another user's.
- [ ] Success criterion 5 from the spec holds.

---

## Phase 5: Admin surface

### Task 12: Admin plugin and hotel routes

**Description:** One plugin under `/v1/admin` with `requireAdmin` attached once.

**Acceptance criteria:**

- [ ] `GET /v1/admin/hotels` lists all; `GET PATCH DELETE /v1/admin/hotels/:hotelId` act on any.
- [ ] There is no `POST /v1/admin/hotels`. The admin MUST NOT create ownerless hotels.
- [ ] A `user` calling any `/v1/admin/*` route answers 403; anonymous answers 401.

**Verification:**

- [ ] Tests using a seeded admin, and a `user` rejected on every admin route.
- [ ] `requireAdmin` is attached once at registration, not per route.

**Dependencies:** T11, T5.

**Files:** `src/routes/admin/*`, `src/app.ts`, `src/routes/index.ts`, `src/test/helpers.ts`

**Scope:** M

### Task 13: Admin room and user routes

**Description:** Any hotel's rooms, and the account list.

**Acceptance criteria:**

- [ ] `GET POST /v1/admin/hotels/:hotelId/rooms` and
      `GET PATCH DELETE /v1/admin/hotels/:hotelId/rooms/:id`.
- [ ] A room not belonging to the named hotel answers 404.
- [ ] `GET /v1/admin/users` never includes `password_hash`.

**Verification:**

- [ ] Tests: admin writes to a hotel it does not own; mismatched hotel/room 404; the user list
      is asserted against a typed shape with no hash field.

**Dependencies:** T12.

**Files:** `src/routes/admin/*`, `src/test/types.ts`

**Scope:** M

### Task 14: Update CLAUDE.md

**Description:** Record the conventions this work establishes.

**Acceptance criteria:**

- [ ] Sections for authentication, scoping and CSRF, in the existing task-oriented style.
- [ ] The rule that tenant routes MUST NOT read a hotel id from client input.
- [ ] The same-registrable-domain deployment constraint.
- [ ] The `ON DELETE RESTRICT` note from the hotels work is corrected to CASCADE.

**Verification:**

- [ ] `yarn format:check` and `yarn lint` pass. XO lints markdown; every fence needs a language.

**Dependencies:** T13.

**Files:** `CLAUDE.md`

**Scope:** XS

### Checkpoint E — complete

- [ ] All five gates pass, and every suite passes alone.
- [ ] All six spec success criteria hold.
- [ ] No credential appears in any tracked file.

---

## Risks and mitigations

| Risk                                                              | Impact | Mitigation                                                                                     |
| ----------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------- |
| Attaching `authenticate` globally 401s ~47 existing tests at once | High   | Attach per plugin as each is converted. Tasks 7–13 each keep the suite green.                  |
| A cross-tenant leak ships silently                                | High   | Cross-tenant read, write and delete tests are acceptance criteria on T11, not an afterthought. |
| `@node-rs/argon2` fails to install on the deploy host             | Medium | Prebuilt binaries, no node-gyp. Verify in `yarn build` at T3, long before deploying.           |
| Rate-limit state leaks between suites and hides a real 429        | Medium | `resetState` already clears it. T8 asserts a real 429, per `CLAUDE.md`.                        |
| Task 10 deletes hotels coverage before its replacement exists     | Medium | Write `/v1/hotel` tests in the same task, never as a follow-up.                                |
| The dev database holds rows that block a NOT NULL column          | Low    | `users` is empty. T2 verifies against a dropped-and-recreated database too.                    |

## Open questions

None blocking. Two carried from the spec: the monorepo layout, and moving sessions to
Postgres if the third managed service becomes unwelcome.

## Deviations from this plan, as built

- **Task 10 was split** into 10a (create and read) and 10b (rename and delete).
- **`/v1/hotels` was removed in Task 11, not Task 10.** The rooms suite created its hotels
  through it, and Task 11 rewrote that suite anyway.
- **`src/utils/password.ts` was added**, as this plan anticipated; the spec's file list omits it.
- **Register returns the csrf token**, which Task 9 required only of login and `me`. Without it
  the first mutating request after signup always fails.
- **The admin room routes share the rooms service** rather than duplicating it. Those queries
  are already scoped by hotel; only the source of the id differs.
- **The rate limit and error suites** now register their own anonymous probe routes instead of
  borrowing `/v1/rooms`, which stopped being anonymous in Task 11.
