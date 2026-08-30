# Spec: Authentication and hotel tenancy

**Status:** implemented; landed on `main` 2026-08-29. Its plan is archived under `docs/plans/`.
**Source:** confirmed intent, `~/Documents/Claude/fastify-drizzle-auth-and-tenancy.md` (2026-08-29),
refined by the design discussion of 2026-08-29.
**Conventions:** `CLAUDE.md` governs. This spec adds to it and MUST NOT contradict it.

## Objective

Give the API two tiers. One seeded admin reaches everything through a separate surface. A
self-registered account owns at most one hotel and reaches only that hotel's rooms.

Today every route is anonymous and `hotelId` arrives in the request body, so any caller may
name any hotel. This replaces that with identity.

**Success looks like:** a logged-in user CRUDs their own hotel's rooms, and cannot observe or
modify another hotel's data through any route, by any parameter.

## Consumers

A React single-page app, built to static assets, is planned. It will be deployed separately
from the API — Cloudflare Pages for the app, Render for the API. It is first-party: same
project, same owner, no third-party API consumers and no native mobile client.

That shape decides the authentication mechanism. See Sessions.

## Scope

In: registration, login, logout, sessions, CSRF, password storage, the admin seed and its
surface, hotel ownership, route scoping, and the rooms foreign key moving to
`ON DELETE CASCADE`.

Out: sub-roles within a hotel, invites, multiple accounts per hotel, password reset, email
verification, and moving the frontend into this repo.

## Tech stack

Existing: Fastify 5, Drizzle 0.45 on Postgres 18, node-redis 6, Zod 4, TypeScript 6.0.3.

New dependencies. Both require approval before install.

| Package           | Purpose                                                                  |
| ----------------- | ------------------------------------------------------------------------ |
| `@fastify/cookie` | Signed session cookie. Fastify does not parse cookies natively.          |
| `@node-rs/argon2` | argon2id hashing. Prebuilt binaries, so no node-gyp in the deploy build. |

`@fastify/jwt` is deliberately not used. See Sessions.

## Commands

No new gates. The five CI commands remain the contract.

```text
yarn typecheck        tsc --noEmit
yarn lint             xo
yarn format:check     prettier --check .
yarn test             node:test via tsx, serialised
yarn build            compile to dist
yarn db:generate      generate a migration from src/db/schema/
yarn db:migrate       apply pending migrations
yarn db:seed          NEW. Create the admin from env. Idempotent.
```

`yarn db:seed` MUST be safe to run repeatedly. A second run MUST NOT create a second admin,
and MUST NOT silently reset a changed password.

## Project structure

```text
src/db/schema/users.ts          CHANGED  password_hash, role, hotel_id
src/db/schema/rooms.ts          CHANGED  hotel foreign key to ON DELETE CASCADE
src/db/seed.ts                  NEW      one-shot admin seed, mirrors db/migrate.ts
src/routes/auth/                NEW      register, login, logout, me
src/routes/hotel/               NEW      the caller's own hotel, replaces routes/hotels/
src/routes/admin/               NEW      admin-only hotels and rooms
src/routes/rooms/               CHANGED  scope from identity, no hotelId input
src/utils/session.ts            NEW      create, read, refresh, destroy over redis
src/utils/auth.ts               NEW      authenticate, requireHotel, requireAdmin, requireCsrf
src/utils/redis.ts              CHANGED  RedisPrefixes gains 'session'
src/utils/env.ts                CHANGED  ADMIN_EMAIL, ADMIN_PASSWORD, COOKIE_SECRET,
                                         SESSION_TTL_S
src/fastify.d.ts                CHANGED  request.user
src/test/helpers.ts             CHANGED  resetState clears users and session keys
src/test/types.ts               CHANGED  auth and admin response shapes
.env.example                    CHANGED  new keys with placeholder values only
```

## Data model

```ts
// src/db/schema/users.ts
export const users = pgTable(
  'users',
  {
    id: id(),
    email: varchar('email', { length: 256 }).notNull(),
    passwordHash: varchar('password_hash', { length: 256 }).notNull(),
    role: varchar('role', { length: 20 }).notNull().default('user'),
    hotelId: uuid('hotel_id').references(() => hotels.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('users_email_lower_unique').on(sql`lower(${table.email})`),
    check('users_role_valid', sql`${table.role} in ('admin', 'user')`),
  ],
);
```

- `hotel_id` is nullable. Zero or one, never more. A registered user has none until they
  create a hotel. The admin never has one.
- There MUST NOT be a unique index on `hotel_id`. One account per hotel is enforced in the
  registration path, so lifting the rule later is a code change and not a migration.
- `role` is a varchar with a check constraint, not a pg enum. A future hotel-level role is
  then an edited constraint, not `ALTER TYPE`.
- `users.hotel_id` is `ON DELETE SET NULL`. Deleting a hotel returns its owner to zero.
- `rooms.hotel_id` moves from `ON DELETE RESTRICT` to `ON DELETE CASCADE`.

Deleting a hotel therefore deletes its rooms and frees its owner to create another. That is
one irreversible statement, and it is intended.

## HTTP surface

The tenant surface MUST NOT accept a hotel id from the client, anywhere, in any form. Scope
comes from identity alone. This is why the caller's own hotel is addressed as a singular
resource with no id in the path.

### Tenant

| Method           | Path                | Auth            | Notes                                                    |
| ---------------- | ------------------- | --------------- | -------------------------------------------------------- |
| POST             | `/v1/auth/register` | none            | 201. Creates a `user` with no hotel. Starts a session.   |
| POST             | `/v1/auth/login`    | none            | 200. Its own rate limit.                                 |
| POST             | `/v1/auth/logout`   | session         | 204. Destroys the session server side.                   |
| GET              | `/v1/auth/me`       | session         | 200. The caller, their hotel if any, and the CSRF token. |
| POST             | `/v1/hotel`         | session         | 201. Only while `hotel_id IS NULL`. 409 otherwise.       |
| GET              | `/v1/hotel`         | session + hotel | 200. The caller's own.                                   |
| PATCH            | `/v1/hotel`         | session + hotel | 200. Rename.                                             |
| DELETE           | `/v1/hotel`         | session + hotel | 204. Cascades rooms, nulls `hotel_id`.                   |
| GET POST         | `/v1/rooms`         | session + hotel | Scoped to `request.hotelId`.                             |
| GET PATCH DELETE | `/v1/rooms/:id`     | session + hotel | 404 when the room is another hotel's.                    |

### Admin

Registered as one plugin under `/v1/admin` with a single `requireAdmin` preHandler, so the
rule is enforced once rather than per route.

| Method           | Path                                  | Notes                                            |
| ---------------- | ------------------------------------- | ------------------------------------------------ |
| GET              | `/v1/admin/hotels`                    | List every hotel.                                |
| GET PATCH DELETE | `/v1/admin/hotels/:hotelId`           | Any hotel.                                       |
| GET POST         | `/v1/admin/hotels/:hotelId/rooms`     | Any hotel's rooms.                               |
| GET PATCH DELETE | `/v1/admin/hotels/:hotelId/rooms/:id` | 404 when the room is not that hotel's.           |
| GET              | `/v1/admin/users`                     | List accounts. MUST NOT include `password_hash`. |

The admin MUST NOT create hotels. A hotel created by the admin would have no owner, a state
the model does not otherwise permit. Hotels are created by the account that will own them.

`/health/*` stays anonymous and unchanged.

**This replaces the current `/v1/hotels` routes.** `src/routes/hotels/` is split into
`routes/hotel/` (the caller's own, no id) and `routes/admin/` (any, by id).

## Authorization model

Four preHandlers. Scoping lives in one place.

- `authenticate` reads the session cookie and sets `request.user` as
  `{ id, email, role, hotelId }`. Missing or expired session answers 401.
- `requireHotel` answers 403 when `request.user.hotelId` is null.
- `requireAdmin` answers 403 when `request.user.role` is not `admin`. Registered once on the
  `/v1/admin` plugin.
- `requireCsrf` runs on POST, PATCH and DELETE. See CSRF.

`request.hotelId` is derived from `request.user`, never from input. A tenant route handler
MUST NOT read a hotel id from the body, the query, or the path. There is no role branch in
the tenant path.

A room belonging to another hotel answers **404, not 403**. Existence is not disclosed.

## Sessions

Session cookies, not JWT. The consumer is a first-party browser app, and a token readable by
JavaScript is stolen by any XSS in the app or in one of its transitive dependencies. An
`httpOnly` cookie cannot be read by script at all. A session is also revocable: logout and a
password change end access immediately, which a signed token cannot do without a denylist —
server state, which is the thing a token was meant to avoid.

- Opaque id, 32 bytes from `crypto.randomBytes`, stored in Redis under `session:<id>`.
- Cookie flags: `httpOnly`, `sameSite=lax`, `secure` when `NODE_ENV=production`, `path=/`,
  signed with `COOKIE_SECRET`.
- **No `Domain` attribute.** The cookie stays host-only to the API's hostname, so it is never
  sent to a sibling subdomain.
- TTL is `SESSION_TTL_S`, default 7 days, refreshed on use.
- Logout MUST delete the Redis key.
- `RedisPrefixes` gains `'session'`, and `RedisClient` gains only the methods that write it,
  per `CLAUDE.md`.
- The rate limiter's `skipOnError` MUST NOT extend here. A Redis outage MUST fail
  authentication closed.

### Deployment constraint

The app and the API MUST be served from subdomains of one registrable domain, for example
`app.example.com` and `api.example.com`. Hosting platforms are irrelevant; the domain is not.

Serving them from unrelated domains, such as `*.pages.dev` and `*.onrender.com`, makes the
cookie cross-site. It would then require `SameSite=None`, which Safari blocks by default and
other browsers increasingly partition. Authentication would fail for some users and not
others. This is a hard requirement of the design, not a deployment preference.

## CSRF

`SameSite=lax` already blocks the classic cross-site form POST, and the API accepts only
`application/json`, which an HTML form cannot send. Anything that can triggers a CORS
preflight, which the `CORS_ORIGINS` allowlist rejects. A synchroniser token is defence in
depth, and is cheap because the session store already exists.

- A random token is generated with the session and stored beside it.
- It is returned by `POST /v1/auth/login` and `GET /v1/auth/me`, in the body.
- `requireCsrf` requires it in an `X-CSRF-Token` header on every POST, PATCH and DELETE, and
  compares it to the session's value.
- `/v1/auth/register` and `/v1/auth/login` are exempt. There is no session to protect yet.

## Passwords

- argon2id, default parameters from `@node-rs/argon2`.
- The hash MUST NOT appear in any response body, log line, or error message.
- Login MUST answer the same 401 for an unknown email and a wrong password, and MUST hash a
  dummy password when the email is unknown, so the response time does not disclose which
  addresses exist.
- Email comparison MUST use `lower(email)` to hit the existing functional index.
- Login has its own rate limit, stricter than the global one, via the existing per-route
  child store.

## Admin seeding

`yarn db:seed` reads `ADMIN_EMAIL` and `ADMIN_PASSWORD` from the environment. Both MUST be
absent from git. `.env` is already ignored. `.env.example` carries the keys with placeholder
values only.

The seed MUST refuse to run when either variable is unset. There MUST NOT be any HTTP path
that grants the `admin` role. Registration always produces `user`.

## Code style

Follows `CLAUDE.md`. Services take the database as a parameter. Errors are thrown with
`httpError`. Constraint violations are translated in the service via `isConstraintViolation`.

```ts
// src/routes/auth/auth.service.ts
export const findUserByEmail = async (
  database: Database,
  email: string,
): Promise<User | undefined> => {
  // Compared on lower(email), so the functional index is used and casing cannot
  // register a second account.
  const [user] = await database
    .select()
    .from(users)
    .where(eq(sql`lower(${users.email})`, email.toLowerCase()));

  return user;
};
```

## Testing strategy

`node:test` through `tsx`, serialised, driven by `app.inject()`. No port is bound.

- `resetState` MUST clear `rooms`, `users`, `hotels`, the rate-limit keys, and the new
  `session:*` keys. A leaked session would let one suite authenticate as another's user.
- Each suite MUST pass when run alone.
- Typed shapes from `src/test/types.ts`. An untyped `json()` read compares `undefined`.

Required coverage, at minimum:

| Concern            | Test                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------- |
| Cross-tenant read  | User A GETs user B's room by id. 404.                                                 |
| Cross-tenant write | User A PATCHes and DELETEs user B's room. Both 404.                                   |
| No hotel id input  | An unknown field on a room body is rejected. The body schema is strict.               |
| Anonymous access   | Every `/v1` route except register and login answers 401 without a cookie.             |
| Non-admin on admin | A `user` calling any `/v1/admin/*` route answers 403.                                 |
| Second hotel       | A user with a hotel POSTing `/v1/hotel` answers 409.                                  |
| No hotel           | A user without a hotel calling `/v1/rooms` answers 403.                               |
| Hotel delete       | Rooms are gone, the owner's `hotel_id` is null, and they may create again.            |
| Logout             | The cookie no longer authenticates on the next request.                               |
| CSRF               | A POST without `X-CSRF-Token`, and one with another session's token, both answer 403. |
| Duplicate email    | Registering `A@x.com` then `a@x.com` answers 409.                                     |
| Login limit        | Repeated failures answer 429 before the global limit would trigger.                   |
| Login disclosure   | An unknown email and a wrong password return the identical body.                      |
| Admin reach        | The admin reads and writes a hotel it does not own.                                   |
| Leakage            | No response body contains `passwordHash`.                                             |

## Boundaries

**Always:** hash before storing; read scope from `request.user`; run all five gates before
committing; add a new env var to both `env.ts` and `.env.example`.

**Ask first:** installing `@fastify/cookie` or `@node-rs/argon2`; any schema change; altering
rate-limit defaults; changing the session cookie's flags.

**Never:** commit `.env` or a real credential; store a plaintext password; return
`passwordHash` in a response; add an HTTP path that grants `admin`; read a hotel id from
client input on a tenant route.

## Success criteria

1. All five gates pass.
2. Every test in the table above passes, and each suite passes alone.
3. `yarn db:seed` run twice produces exactly one admin.
4. No `/v1` route is reachable without a session, except register and login.
5. `grep -rn "hotelId" src/routes/rooms` shows no read from body, query, or params.
6. No credential appears in any tracked file.

## Open questions

None blocking. Two things to revisit later:

1. **Monorepo layout.** The React app is planned but not in this repo. Moving it in will mean
   a workspace layout and a shared types package. Out of scope here.
2. **Sessions in Postgres instead of Redis.** Redis is load-bearing once sessions exist. If
   the third managed service is ever unwelcome at deploy time, sessions can move to Postgres.
   That is a contained swap, and a decision for then.
