# CLAUDE.md

Fastify + DrizzleORM (Postgres) + Redis API starter. TypeScript, ESM, `@api/*` aliased to `src/*`.

This package is `apps/api` in the pnpm/turbo workspace rooted one level up — see the root `CLAUDE.md` for Node/pnpm pinning and workspace-wide commands. It also carries the rule that **how the code works now is not an argument** about how it should be designed — read that before answering any design question here. The commands below run from this directory; from the repo root, prefix with `pnpm --filter api run` (e.g. `pnpm --filter api run test`).

## Project map

- `src/app.ts` — `buildApp()`: registers plugins, mounts routes under `/v1`. No side effects on import.
- `src/schema-compilers.ts` — how this app compiles schemas: the `ajv` options and the schema controller `buildApp()` passes to `fastify()`. Both fail open, so both are guarded by `tests/app.test.ts`.
- `src/openapi.ts` — what the generated document says about itself: the OpenAPI version, info, `servers`, the security schemes, the tag list, and the `transform` that trims a collection path's trailing slash. It restates no route schema.
- `src/index.ts` — entry point: signal handlers and `listen()`. The only module with import-time side effects.
- `src/db/schema/` — Drizzle tables, one per file; `columns.ts` has shared `id()`/`timestamps`; `index.ts` barrels.
- `src/db/client.ts` — `createDbClient()` factory.
- `src/db/index.ts` — `dbPlugin`, decorates `fastify.db`/`request.db`.
- `src/db/migrate.ts`, `src/db/migrations/` — one-shot migration runner and generated SQL.
- `src/db/seed.ts` — `pnpm run db:seed`, which creates one account with the role in `USER_ROLE` (`USER_EMAIL`/`USER_PASSWORD`/`USER_ROLE`, defaulted to a development admin outside production and undefaulted under it). The only self-service writer of the `admin` role.
- `src/routes/` — route modules + barrel. `routes/health/` is mounted outside `/v1`.
- `src/routes/hotels/` — the hotel tree. Everything hotel-scoped mounts beneath `/:hotelId`.
- `src/routes/docs/` — `docsPlugin`, which registers the generator and the UI at `/docs`, or nothing. Gated on `DOCS_ENABLED`. **This API has one consumer, `apps/web`, and it does not read the document** — it takes its types from `packages/schemas`. So the document is a reference for whoever works on this API, not a published contract, and MUST NOT be weighed as one when deciding how the two apps share types and rules. There is no external consumer to keep it stable for.
- `src/routes/scope.ts` — resolves and authorizes which hotel a request operates on. One file, one decision.
- `src/routes/auth/`, `routes/users/` — not hotel-scoped: sessions, and the operator's account management. Both import `roleSchema`/`Role` and `emailSchema` from `schemas` rather than declaring their own — see the root package's `packages/schemas` entry.
- `src/utils/` — `env`, `logger`, `redis`, `rate-limit`, `errors`, `db-errors`, `documents` (the identity rules a write document MUST satisfy), `cursor` (`paginate`, which owns the whole paging protocol for one request, and `seekBefore`, the row-value comparison it is consumed by; the codec, `takePage`, `collectionLinks` and `canonicalFilters` are private to it), `filters` (`containsPattern`), `paths` (`selfLink`, and `API_VERSION` re-exported from `schemas` rather than declared here), `auth`, `session`, `password`, `query`; barrelled at `@api/utils`. Role is not here either — it moved to `packages/schemas` once `apps/web` needed the same type, and `API_VERSION` followed once `apps/web` needed to build request paths from the same value rather than hardcoding `/v1`.
- `tests/` — every test, mirroring `src/`. `helpers.ts` (`startTestApp`, `resetState`, `registerUser`, `loginAs`, `loginAsAdmin`) and `types.ts` (response shapes) sit at its root, aliased to `@tests/*`.
- `src/fastify.d.ts` — `FastifyInstance`/`FastifyRequest` augmentation for `db`, `redis`, `user` and `hotelId`.
- Specs and plans for this package live in the root `docs/` — see the root `CLAUDE.md` for that workflow. They moved out of this package because a spec or plan MAY now span both `apps/api` and `apps/web`.

## Commands

| Command                    | What it does                                                                                                                                             |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install`             | Install dependencies                                                                                                                                     |
| `cp .env.example .env`     | Optional in dev (everything defaults to the docker-compose services); `.env.example` is the list of what the app reads                                   |
| `docker compose up -d`     | Start Postgres (5432) and Redis (6379). Required before `pnpm run test`                                                                                  |
| `pnpm run dev`             | Apply migrations, then dev server with hot reload                                                                                                        |
| `pnpm run lint`            | Lint with oxlint, type-aware (`.oxlintrc.json`)                                                                                                          |
| `pnpm run prettier`        | Format the repo (writes)                                                                                                                                 |
| `pnpm run format:check`    | Check formatting without writing — **this is the CI one**; `pnpm run prettier` rewrites and would always pass                                            |
| `pnpm run typecheck`       | `tsc --noEmit`                                                                                                                                           |
| `pnpm run db:generate`     | _Generate_ a migration from `src/db/schema/`. Applies nothing                                                                                            |
| `pnpm run db:migrate`      | _Apply_ pending migrations                                                                                                                               |
| `pnpm run db:migrate:dist` | Same, against the compiled build — deployments run this before `pnpm run start`                                                                          |
| `pnpm run build`           | Type-check, compile to `dist`, rewrite path aliases, copy migrations in                                                                                  |
| `pnpm run start`           | Run the compiled server from `dist/index.js`                                                                                                             |
| `pnpm run test`            | Node's built-in runner via `tsx`. Creates and migrates its own `ratemate_test` database, so dev data is never touched. Override with `TEST_DATABASE_URL` |
| `pnpm run test:watch`      | The same, re-running on change                                                                                                                           |

## When writing imports

- Every relative import needs an explicit `.js` extension; directory imports MUST name `/index.js` (`./utils/index.js`, not `./utils`). Same for `@api/*` — `@api/utils/index.js`. Omitting it fails to compile with TS2835.
- Order: relative imports first, then `@api/...`. Not lint-enforced — oxlint's `import` plugin has no import-order rule. Follow it by convention.
- Import shared utils from `@api/utils`, not deep paths.
- `@tests/*` resolves to `tests/*`.

## When adding a route or resource

- Follow `src/routes/users/` as the template: `users.schema.ts` (JSON Schema, built with TypeBox; a `Type.Object()` **is** a JSON Schema object, passed straight to each route's `schema` option, and params, body and query are typed from it with no manual generics), `users.service.ts` (Drizzle queries), `users.routes.ts` (HTTP wiring only), `index.ts` re-exporting the routes.
- Type a route module `FastifyPluginAsyncTypebox`, and derive types with `Static<typeof schema>`. Do NOT add a validation library on top of them: `ajv` and `fast-json-stringify` are Fastify's own compilers, and this codebase deliberately does not layer an adapter over them.
- JSON Schema validates; it does not transform. Normalising a value — trimming a name, splitting a list — belongs in the service or, for config, in `parseEnv`. A schema MAY refuse a value it cannot fix: `hotels.name` carries `pattern: '\\S'` so a blank name is a 400, and `hotels.service.ts` trims what it accepts.
- A flat file is fine for something with no schema or DB logic.
- Re-export from `routes/index.ts` and register in `src/app.ts` with its own prefix.
- Every route MUST declare `tags` and `summary`. They are what group and name it in the generated document; without them it lists as an untitled entry. `tests/app.test.ts` fails on a route missing either. Add `description` where behaviour is not evident from the path.
- Every response MUST be described. The prose belongs on the response schema, not the route, so one description serves every route answering with that shape. `tests/app.test.ts` fails on a response left with the generator's `Default Response` placeholder.
- A route declares nothing for documentation beyond that. The document is generated from the schemas the route already carries, so a wrong document means a wrong schema.
- The document is OpenAPI **3.1**, set explicitly in `src/openapi.ts` over the generator's 3.0 default. `Type.Union([X, Type.Null()])` renders as `type: 'null'` inside an `anyOf`, which 3.0 has no spelling for and its schema refuses -- a client generated from a 3.0 document types a session's `hotelId` as a string and loses the null that means it owns none. Do NOT lower it. `tests/app.test.ts` pins the version.
- Every `/v1` route except `auth/register` and `auth/login` MUST carry `authenticate`. A route reachable without it is anonymous, and nothing else will catch that. A resource mounted inside the hotels tree inherits it.
- Services take the db instance as a parameter — never import a module-level one.
- A response shape and the mapper that produces it live together in the module's `*.schema.ts`. The admin surface imports both rather than restating them: the shape of a resource MUST NOT differ by who is asking.
- **Every `/v1/hotels` and `/v1/users` response is a JSON:API document.** A read answers `{ data }`, a collection `{ data: [...], links }`, and a failure `{ errors: [...] }` — never a bare resource. `/v1/auth/*` and `/health` are deliberately outside that: login takes credentials, which are not the attributes of a resource, and a probe is not one either. They share only the error document. See spec `0020`.
- The API serves JSON:API documents as `application/json`, which the specification does not permit — it requires `application/vnd.api+json` with its own 415 and 406 rules. That is a **knowing deviation**, recorded in spec `0020` and deferred to its own follow-up spec. Nothing here may assume it is permanent: the hook that would set the type MUST be registered per route plugin, not on the root instance, because `/health` and `/v1/auth/*` keep `application/json` when the rest moves.
- A screen MUST be able to get everything it renders in **one** request, so a client never merges two lists to fill a column. The admin hotels table shows the owner's name, so `GET /v1/hotels?include=owner` carries the account in the document's `included` rather than leaving the table to look the owner up in `/v1/users`.
- An embed a caller has to ask for is an `include`. `?include=owner` is declared in `schemas` (`HOTEL_INCLUDES`, `hotelQuerySchema`), and its enum is the whole vocabulary — an unknown value is a 400, never a word quietly ignored. A route that does not offer one MUST still declare `querystring: noQueryParametersSchema`, or `?include=owner` there answers 200 as though it had been honoured. The value travels to the service as itself (`HotelInclude`), never decoded into a boolean at the route: the one place a member of the enum is read for its meaning is the query that honours it, so a second member is one site to change rather than one per caller.
- **An include MUST govern the statement, not just the response.** `hotels.service.ts` builds a different `select` and joins `users` (inner, since `owner_id` is `NOT NULL` with an FK) only when the owner was asked for. Fetching a relation and then dropping it on the way out makes `include` cost what no `include` costs, which is decoration.
- An included resource is the **whole** resource object that resource's own route answers with, never a subset picked from it. A hotel's owner is `accountResourceSchema`, and `toHotelDocument` calls `toAccountResource` to build it. A picked subset is a third shape: a caller holding one cannot pass it where an account is expected.
- `included` is one flat array for the whole document, deduplicated by `(type, id)`. Forty hotels owned by three accounts carry three, and a client resolves an owner by the identity its hotel points at — never by position.
- A foreign key is **linkage, not an attribute** — the specification says a resource object's attributes SHOULD NOT carry one. A hotel names its owner in `relationships.owner.data`, which is present whatever the include says, so a caller wanting only the id never has to fetch an account to get one.
- The mapper takes the row as selected (`HotelSummary`), and `.returning()` cannot carry a join, so a write reads its answer back.
- **A write takes a document too**, and its identity rules are the specification's, enforced by `assertCreateDocument`/`assertUpdateDocument` in `utils/documents.ts`: a `data.type` the collection is not made of is **409**, a `data.id` naming another resource is **409**, and a create carrying its own id is **403** — the server assigns ids. A successful create answers **201 with a `Location`** naming what it made. None of these is a validation failure, which is why `requestTypeSchema` and `requestIdSchema` are plain strings: a literal would make each a 400 before a handler could tell them apart.
- A `PATCH` document MUST name the resource the path addresses, compared against the **resolved** id — `/v1/hotels/me` addresses a uuid, and a document naming that uuid names the same hotel.
- A `PATCH` is a **partial** update, so `attributes` is optional and an omitted member is left as it is — never written as nothing. It MUST still carry at least one attribute or relationship: an empty edit is a no-op the caller almost certainly did not intend. The users side spells that `minProperties: 1` within `attributes`; the hotels side spells it as an `anyOf` across `attributes` and `relationships`, because a hotel's owner is the second thing an edit may name.
- A closed set of strings uses `Type.Enum([...])`, not a union of `Type.Literal`. It emits the `enum` keyword, which is what a documentation generator has a direct path for, and it reports one failure rather than one per branch: an unknown `NODE_ENV` reads `must be equal to one of the allowed values`, not three copies of `must be equal to constant` plus an `anyOf` summary. `Type.Union` is still right for a genuinely mixed set -- `scope.ts` accepts the literal `me` or a uuid, which is not an enum.
- A mapper MUST annotate its return type as the response schema's own `Static<>` type (`HotelResource`, `HotelDocument`, `AccountDocument`). `fast-json-stringify` writes a response by following the schema, not by checking a value against it: a `null` in a non-nullable field is written as `0` or `""`, and the response is quietly wrong rather than a 500. The annotation is what refuses it. It MUST be written even where it looks redundant, because `reply.send()` is **not** checked against the response schema — only a `return`ed value is, so a route that sends its body has no other guard.
- **List endpoints page with a cursor**, ordered `(created_at DESC, id DESC)` — newest first. `page[size]` defaults to 25 and is capped at 100; a larger value is a **400, not a clamp**. The query reads `size + 1` rows, so whether another page exists costs no second statement, and `links.next` is `null` when it does not. See spec `0020`, which supersedes `0017`'s whole-collection rule and revives `0003`'s design.
- A cursor is **opaque** and MUST stay so: base64url of the last row's sort key plus the filters it was minted under. A client follows `links.next` rather than building a query, which is what leaves the sort key free to change. A malformed one is `ERR_INVALID_CURSOR`; one replayed under different filters is `ERR_CURSOR_STALE`, because seeking with it would answer a confidently wrong list rather than an error.
- **A cursor is client input, and base64url is an encoding rather than a signature.** Anyone may decode one, edit it and send it back. So it MUST carry only the sort key and the filters it was minted under, and MUST NOT carry scope or any other authorization state. Scope is recomputed from the session on every request and applied as a `WHERE` clause — putting it in the cursor instead would let a forged one read another tenant's rows. The filters are safe there because the decoder only compares them against the ones the live query already asked for; it never reads them back out as what to query.
- **There is no `sort`.** `?sort=` is a 400. A keyset cursor encodes whatever the list is ordered by, so every sortable column would cost its own composite index and a second class of stale cursor. Fixing the order at `(created_at, id)` is what makes one codec and one predicate enough.
- The two collections filter differently, because their screens do. `/v1/hotels` takes `filter[name]`, one column, case-insensitive contains. `/v1/users` takes **one search**, `filter[q]`, matched against name, email and role and **ORed** — a single box finds a row on any column, where a pair of filters would narrow by both. The server owns which columns a search covers: a client naming them would be an arbitrary field list to validate for no gain. An unknown `filter[...]` is a 400, `filter[name]` on `/v1/users` included.
- `/v1/users` additionally takes `filter[unassigned]`, a **boolean over the relationship** rather than an attribute: `true` restricts to accounts owning no hotel, which is the set a hotel may still be assigned to. It ANDs with `filter[q]`. It is `NOT EXISTS` against `hotels`, not a left join with a null test — the anti-join states the question directly and cannot multiply a row. `/v1/users` MUST NOT gain a parameter naming a _particular_ hotel: that would make the accounts collection take a hotel's identity as an argument to serve one screen, and the client already holds the hotel's own owner from `?include=owner`. See spec `0021`.
- A caller's text is **text, not syntax**. `containsPattern` (`utils/filters.ts`) escapes `\`, `%` and `_` before they reach `ILIKE`, or a filter of `%` would match every row. The backslash MUST be escaped first, or it escapes the escapes added after it.
- A route that takes no query parameters MUST still declare `querystring: noQueryParametersSchema`, and a list route MUST declare its collection query schema. Omitting the schema does not make a route strict, it makes it unchecked: Fastify validates nothing, and a caller sending `?limit=` or `?offset=` from a contract this API does not have is answered 200 as though it had been honoured.
- Query parameter names carry their brackets literally (`'page[size]'`, `'filter[name]'`). Fastify's parser does not expand them into a nested object, so that is what a schema declares — and it keeps every accepted parameter enumerated, which is what makes an unexpected one a 400.
- Each table carries an index on `(created_at, id)`. It is the seek, not merely the ordering: dropping it turns every page into a scan.
- Timestamps are `precision: 3`, and MUST NOT be widened. A JS Date cannot hold more, so a value read out and written back would not compare equal to the row it came from.
- Changing a timestamp's precision is **not** a metadata-only change. Postgres rewrites the table and holds an `ACCESS EXCLUSIVE` lock for the duration, so migration `0008` MUST be applied before a table has data. The same applies to any future precision change.

## When returning an error

- Throw one of the error types in `src/utils/errors.ts`, built with `@fastify/error`. Do NOT hand-build with `reply.code(...).send(...)` — the shape drifts.
- A new error MUST be declared there with its code named from `ERROR_CODES` in `schemas`, not a literal, and not thrown inline. `packages/schemas/src/errors.ts` is the whole vocabulary a client has to understand — `apps/web` branches on the same names this file throws by.
- The **code** is the identifier, not the message. A client branches on `code`; prose gets reworded. Fastify's own codes (`FST_ERR_VALIDATION`) pass through unchanged.
- Every failure answers `{ "errors": [ ... ] }` — on `/v1/auth/*` and `/health` as much as on the resource routes, so a client has one error path. An error object's `id` is the request id, `status` is the code **as a string**, `title` is the status phrase and does not change between occurrences, and `detail` is the message this occurrence carries.
- **One error object per response.** The specification permits stopping at the first problem, and `ajv` is configured to do exactly that. Reporting every validation failure at once needs `allErrors` and is a separate decision.
- `source` locates a failure: a JSON Pointer into the request document, or the query parameter that was refused. A **missing** property is named, because the schema's own `required` list is what names it. A **rejected extra** key never is — that text is the caller's, and naming it would put attacker-chosen prose in a body a frontend may render. An unknown key therefore locates nothing.
- The same rule governs a message: `ResourceTypeMismatch` names the type the collection **is** made of, never the one the caller sent.
- 5xx never returns its own message or its own code: a driver error's message is the failing SQL, table and column names included, and its code is part of the same failure. Both are replaced with `ERR_INTERNAL`. It goes to `request.log.error`; the client gets generic status text. This is deliberately not relaxed in development.
- Declare `errorResponse[NNN]` for every error status a route can answer. A status left undeclared is one the generated documentation will not carry. Three are systematic rather than per-route:
  - **400** -- any route carrying a `body`, `params` or `querystring` schema. Every strict schema, every refused coercion and every `minProperties` rule produces one. Only the four routes with no input schema do not: `GET /v1/auth/me`, `POST /v1/auth/logout` and the two health probes.
  - **429** -- every route the limiter covers, which is all of them except the two health probes, since those set `config: { rateLimit: false }`.
  - **500** -- every route whose handler can raise, which is all of them except the two health probes. `health.service.ts` catches its own failures and reports them as a body, so a probe cannot reach `errorHandler` and MUST NOT document a status it cannot answer.
- `errorResponse` is a map from status to a `$ref` at the one `errorDocumentSchema` — declared in `schemas`, re-exported from `utils/errors.ts` — registered with `addSchema()` under `$id: 'ErrorDocument'` (`ERROR_SCHEMA_ID`, also from `schemas`) before any route. The document then carries one definition rather than a copy per response. Write the statuses out; do NOT replace them with a helper that spreads them in, because such a helper has to assert its own return type and the check that `reply.code()` matches the response map then rests on that assertion rather than on inference.
- Declaring a status means `fast-json-stringify` writes that body, and it drops what the schema does not declare. So `errorDocumentSchema` and `errorHandler` MUST agree: a field added to one and not the other vanishes from the wire rather than failing. `tests/utils/errors.test.ts` pins the 400, 429 and 500 bodies against a declared response map -- a route carrying none cannot see a truncation. The 429 matters most: the rate-limit plugin raises that error, not this codebase, so a plugin upgrade is what would move it.
- A constraint violation MUST be translated in the service, with `isConstraintViolation`, so a driver error code never reaches HTTP wiring. Match the constraint by name: a second constraint on the table would otherwise report the wrong conflict.

## When changing the schema or writing a migration

- A new table is its own file in `src/db/schema/`, re-exported from `schema/index.ts`.
- `pnpm run db:generate`, then `pnpm run db:migrate`. Migrations are generated files — do NOT hand-edit them.
- Primary keys use the shared `id()` helper (uuid), not `serial` — so IDs aren't enumerable ahead of auth.
- Spread the shared `timestamps` object. `updatedAt` uses `$onUpdate()`, so it only refreshes on writes issued through Drizzle, not raw SQL.
- `users.email` is unique via a functional index on `lower(email)`, not a column constraint — any lookup by email MUST compare on `lower(email)` to be case-insensitive and hit that index.

## When accessing the database or Redis

- Use `request.db` / `request.redis` in routes, `fastify.db` / `fastify.redis` in plugins.
- Both are per-instance factories, not singletons — a shared singleton leaks across instances that are built and closed independently, which is what integration suites do. Do not reintroduce one.
- Import the `Database` type rather than writing `typeof db`; there is no module-level `db`.
- `RedisClient` exposes only what the app uses (`incrementInWindow`/`ping`/`close`). Keys are typed through `RedisPrefixes` — add a namespace when you add the method that writes it.

## When registering a plugin or changing startup and shutdown

- `src/app.ts` MUST NOT listen, install signal handlers, or run anything on import — that is what lets tests drive it through `inject()`. Side effects belong in `src/index.ts`.
- `buildApp()` MUST keep `ajv: ajvOptions`, which sets `removeAdditional: false`. Fastify defaults it to `true`, under which `additionalProperties: false` **strips** an unknown key and answers 200 instead of rejecting. Every strict schema here depends on the rejection, and it fails **open**: the route keeps working and silently stops enforcing. `tests/app.test.ts` guards it, and the two strict-body tests in `tests/routes/auth/auth.test.ts` fail with it reverted.
- `buildApp()` MUST keep `schemaController: createSchemaController()`. It builds two `ajv` instances and picks by `httpPart`, so a query string, path segment and header are coerced — they carry only text — and a **JSON body is not**. Without the split, `{"name": 42}` stores the hotel name `"42"` instead of answering 400. It is called per `buildApp()`, so apps built and closed independently do not share an `ajv` pool. See `src/schema-compilers.ts`.
- `useDefaults` is load-bearing and MUST NOT be disabled: it is what applies a schema's `default`.
- A test that sends a well-formed body proves nothing about coercion. A guard MUST send a wrong **type** that would coerce into a _valid_ value — a numeric password of eight digits, not `{"email": 42}`, which fails the email format either way and so discriminates nothing.
- Register `rateLimitPlugin` _after_ `redisPlugin`, whose client it reads, and _after_ `docsPlugin`. The limiter attaches to routes registered after it, and that ordering is the whole of the documentation's exemption.
- Await every `register()` so a failing plugin rejects at its own line rather than out of `listen()`.
- Shutdown is bounded by `SHUTDOWN_TIMEOUT_MS` (default 10s) with an `unref()`ed timer: `server.close()` waits on in-flight requests and every `onClose` hook, so one hung request would otherwise hold the process until SIGKILL.
- Adding a shared service means extending `src/fastify.d.ts` too.

## When writing tests

- Route tests use `app.inject()`. The suite MUST NOT bind a port.
- `startTestApp()` from `tests/helpers.ts` creates the test database if absent, migrates it, and returns a fresh app. Close it in `after()`.
- `resetState(app)` in `beforeEach` clears tables **and** the Redis `ratelimit:*` and `session:*` keys. A surviving session would let one file authenticate as another file's user. The limiter's state outlives an app instance and is shared by every suite — without clearing it one file spends another's allowance and failures depend on file order.
- The suite is serialised (`--test-concurrency=1`) because suites migrate the same database in `before()`.
- Assert against typed shapes from `tests/types.ts` via `response.json<T>()` — `json()` defaults to `any`, so an untyped read of a dropped field silently compares `undefined`.
- Tests live in `tests/`, mirroring `src/`, and MUST NOT sit beside the code they cover. A test for `src/utils/session.ts` is `tests/utils/session.test.ts`.
- Import the code under test through `@api/*`, never a relative path: the mirror means a relative path would climb out of `tests/`.
- `tsconfig.build.json` sets `rootDir` and excludes `tests/`, so nothing test-related reaches `dist`. `tsconfig.json` carries no `rootDir` and stays inclusive, so `pnpm run typecheck` and the editor still check them.
- Check a new suite still passes when run alone (`--test-name-pattern`).

## When touching authentication

- Sessions, not JWT. The consumer is a first-party browser app, and a token readable by script is stolen by any XSS in it or in a dependency. An `httpOnly` cookie is not readable at all, and a session is revocable: logout and a password change end access at once.
- The cookie carries no `Domain` attribute, so it stays host-only and is never sent to a sibling subdomain.
- **The app and the API MUST be served from subdomains of one registrable domain** (`app.example.com`, `api.example.com`). Unrelated domains make the cookie cross-site, which needs `SameSite=None` — blocked by default in Safari. Authentication would then fail for some users and not others. Hosting platforms are irrelevant; the domain is not.
- Role and hotel are read from the database on every request, never carried in the cookie, so a change takes effect at once.
- The rate limiter's `skipOnError` MUST NOT extend to authentication. A Redis outage serves traffic unlimited but MUST fail a login closed.
- Login answers one message for a wrong password and an unknown address, and spends `verifyDummy()` on the unknown branch so it is not the faster answer.
- `POST /v1/users` and `PATCH /v1/users/{id}`, both reachable only by an existing admin, are the HTTP paths to the `admin` role. `pnpm run db:seed` (with `USER_ROLE=admin`, the default) remains the only _self-service_ path — the one that works with no admin yet to call the API.

## When scoping a route to a hotel

- **One tree serves everyone.** `/v1/hotels/{hotelId|me}/...` is used by the owner and the operator alike. There is no separate admin surface, and adding one would reintroduce the mistake this replaced.
- `src/routes/scope.ts` is the single place that decides which hotel a request may touch. It is explicit allows and a **terminal deny**, so a role added later that forgets its branch is refused rather than admitted. Do NOT rewrite that final `throw` as a negated condition.
- `me` means the caller's own hotel. A caller with exactly one SHOULD use it: restating an id the server already holds is an opportunity to send the wrong one. An owner MAY also use their own uuid.
- The scope hook is registered once on the `/:hotelId` subtree and sets `request.hotelId`. A resource mounted beneath it is authorized **by construction**, not by remembering.
- **Adding a hotel-scoped resource is one line**, in `routes/hotels/hotels.routes.ts`:
  - `await fastify.register(xRoutes, { prefix: '/xs' });`
  - Its handlers read `request.hotelId` and never know whether a tenant or the operator is calling.
- Scope MUST be a `WHERE` clause on every statement, never a check applied after a row is fetched. A missed check reads another hotel's data; a missing clause returns nothing.
- Another hotel answers **404, not 403**, on every verb. Its existence is not disclosed.
- The body and query schemas keep `additionalProperties: false`. The hotel id belongs in the **path**, where it is authorized; a hotel id in a body or query is a 400.
- Only two routes are not hotel-scoped and so need an explicit `requirePermission`: `GET /v1/hotels` (`MANAGE_ANY_HOTEL`) and `GET /v1/users` (`MANAGE_ANY_USER`). Everything else defers to the resolver.
- An administrator MAY own a hotel like anyone else; nothing depends on them not owning one. `POST /v1/hotels` and `PATCH /v1/hotels/{id|me}` both accept an `ownerId` field, but only from a caller with `MANAGE_ANY_HOTEL` — anyone else sending it is refused with `PermissionRequired`, not silently ignored.

## When adding a mutating route

- `POST`, `PATCH` and `DELETE` MUST carry `requireCsrf` after `authenticate`. It reads the session that hook loads.
- The token is a synchroniser bound to the session, returned by register, login and `/v1/auth/me`, and echoed in `X-CSRF-Token`.
- `register` and `login` are exempt. There is no session to protect yet.

## When handling text a user typed

- **`hotels.name` and `users.name` are the only free-text fields in the API.** Every other field is either format-restricted (`email`) or enum-constrained (`role`). `registerBodySchema` carries `schemas`' `emailSchema` on `email`, whose pattern rejects `<` and `>`, but constrains `name` only for non-blankness — it is genuinely free text, trimmed but not otherwise restricted, and every writer of `users.email` and `users.name` (`register`, the admin-only `POST`/`PATCH /v1/users`, and `src/db/seed.ts`, which reaches the table without passing a route) applies the same rule — they import one `emailSchema` from `schemas` rather than each declaring it. It carries a `pattern`, not `format: 'email'`: a format is a name each validator resolves for itself, and while it was one, the routes (ajv) and `db:seed` (TypeBox) accepted different addresses from the very same schema object. `tests/db/seed.test.ts` compares the script against the real route to keep them honest. So no stored text except a hotel name or a user's name can carry markup. `loginBodySchema` deliberately does not use that shared schema and sets no format, so a hostile address does reach the handler. It is never stored and never echoed: login answers one fixed message. A new free-text column widens this surface and MUST be added to this list.
- Text is stored **raw** and encoded by whatever renders it. Escaping on the way in is the classic mistake: it double-encodes, and the correct escaping depends on the output context — HTML body, attribute, URL, CSS — which an API cannot know.
- `tests/routes/hotels/hotels.test.ts` asserts a hostile name round-trips byte for byte. That test exists to fail if someone adds input sanitisation, so do NOT "fix" it by escaping on write.
- `nosniff` plus `application/json` is what stops a browser rendering a response as HTML. Neither MUST be relaxed.
- A 400 from a strict schema names the rule, not the key: `body must NOT have additional properties`. Neither keys nor values are echoed, so an error message is no longer attacker-influenced text. That is a property of `ajv`, not a guarantee this API makes, so the rule stands regardless: the frontend MUST NOT render an error message as HTML.

### What the frontend inherits

The real risk is on the operator's screen: a tenant names their hotel or themselves, and the admin's listing renders every tenant's hotel name and account name. A payload there runs with an **admin** session, not the author's. React escapes by default, so the rule is a short list of ways to lose that:

- No `dangerouslySetInnerHTML` with a name, an email, or an error message.
- No name in an `href` or `src` — `javascript:` executes. Check the scheme.
- No name assigned to `document.title`, injected into a `<style>`, or passed to a table/chart library that accepts HTML.

## When adding or reading configuration

- Read config through the exported `env` object, never `process.env`.
- A new variable goes in the TypeBox schema in `src/utils/env.ts` _and_ in `.env.example`. A variable needing more than validation — a list, a boolean-or-list — is validated as the string it arrives as and parsed in `parseEnv`.
- `DATABASE_URL`/`REDIS_URL` are required under `NODE_ENV=production`, so a typo fails at boot instead of falling back to localhost.
- `parseEnv` builds its schema from the `NODE_ENV` of the source it is handed, never from the live `process.env`. The production shape drops every development default, and reading a module-level flag instead would put that branch beyond any test — it would then be exercised for the first time by a real production boot. `tests/utils/env.test.ts` covers it.
- A configuration failure MUST report the path and the rule, never the value. `parseEnv` validates with `Value.Check` and `Value.Errors`, **not** `Value.Assert`: `Assert` throws carrying the whole parsed object as `cause.value`, and `env` is parsed at import, so the error escapes uncaught and Node prints a `cause` in full. One bad variable would put `COOKIE_SECRET`, `USER_PASSWORD` and the database password in `DATABASE_URL` into the crash log. This is the boot-time form of the rule that a 5xx never returns a driver error's message.
- `CORS_ORIGINS` is a comma-separated allowlist of origins allowed to send credentialed cross-origin requests.
- `DOCS_ENABLED` defaults to `'true'` outside production and `'false'` under it, because the document publishes every path, parameter and error code. It is a `Type.Enum` of exactly `'true'` and `'false'`, so a typo fails the boot rather than reading as false. Disabled means the routes are never registered: a 403 would report that a document exists.
- `USER_EMAIL`/`USER_PASSWORD`/`USER_ROLE` are `Type.Optional` in **every** environment, and carry their development defaults outside production only. A variable no route reads MUST NOT be made required here: `env` is parsed at import by every entry point, so requiring one would fail `src/index.ts`'s boot — and `db:migrate`'s — over configuration only `pnpm run db:seed` ever looks at. Losing the default does not lose the validation: an unknown `USER_ROLE` is still refused. The requirement belongs to the script instead — `seedConfig` in `src/db/seed.ts` refuses to seed until all three are set, which under production is the only way they can be missing. It validates the address there too, against `schemas`' `emailSchema`, for the same reason: a malformed `USER_EMAIL` in the env schema would fail the server's boot, where in the script it fails only the seed.
- `API_PUBLIC_URL` is read only by the document, as the base URL it advertises. A wrong value misleads whoever reads the docs and cannot change what the API serves, which is why it keeps a development default in production rather than being required there.
- `TRUST_PROXY` defaults to `'false'`. Leave it unless a proxy you control always fronts the app — a blanket `'true'` lets any client choose its own apparent IP, which is the identity both the logs and the rate limiter key on.

## When adding logging or exiting the process

- Prefer the nearest handle: `request.log` in a route (carries `reqId`), `fastify.log` in a plugin, the exported `logger` only outside the Fastify lifecycle.
- Pino takes structured data _first_: `logger.error({ err }, 'message')`, not string interpolation. Pass the error itself, not `String(error)` — `err` is serialized specially.
- `LOG_LEVEL` sets the level. Production emits NDJSON on stdout; development routes through `pino-pretty`, a devDependency that MUST NOT be reachable in a production build.
- Set `process.exitCode` before exiting. Under `pino-pretty` (a worker thread) `logger.flush(cb)` never invokes its callback, so an exit code set only inside it is silently lost and a failed boot reports success.

## When changing rate limiting

- The counter lives in Redis so replicas share one allowance. The plugin's own Redis store is unusable here — it calls `defineCommand`, which the `redis` client does not implement — hence the small store in `src/utils/rate-limit.ts`.
- `child()` MUST return a **new** store keyed by method and URL, never `this`. Sharing one key is wrong both ways: unrelated traffic spends the stricter route's allowance, and because the window is anchored with `PEXPIRE ... NX`, whichever route incremented first fixes the deadline for all — silently collapsing a 15-minute login window to the global minute.
- `skipOnError: true` means a Redis outage serves traffic unlimited, and a broken store fails **silently** — so tests MUST assert a real 429, not just that probes are exempt.
- The 429 MUST come from `errorResponseBuilder` returning `RateLimitExceeded`. The plugin throws whatever that returns, and its own default is a bare `Error` carrying only a `statusCode`, which `errorHandler` reports as `ERR_INTERNAL` -- the 5xx code, on a status a client is meant to read as "retry later". The message is the plugin's, so only the code is ours. `ban` is not enabled; enabling it MUST declare its own 403 rather than widen this error.
- Set `config: { rateLimit: false }` on probe routes; a throttled probe returns 429, which reads as unhealthy.

## When adding a health check

- `/health/live` returns 200 and checks **nothing**. A liveness failure tells the orchestrator to restart the container, and a restart cures nothing wrong with a database — making it depend on one turns a recoverable outage into every replica cycling at once.
- `/health/ready` checks dependencies concurrently with a 2s bound.
- Add new checks in `health.service.ts` and decide deliberately: essential (fails readiness — `status: "error"`, 503, as Postgres does) or not (`status: "degraded"` on a **200**, as Redis does, since the rate limiter runs `skipOnError` and the instance still works).

## When changing API docs or security headers

- `@fastify/helmet` runs with defaults. On JSON responses the live ones are `X-Content-Type-Options: nosniff` and HSTS.
- **The CSP is helmet's default. This app configures none of its own, and the documentation UI needs none.** It loads its scripts and styles from same-origin files, which `default-src 'self'` already allows, and it serves no inline script. `tests/app.test.ts` asserts the UI and a `/v1` route carry the _same_ header, and that the page has no inline `<script>` — which is what keeps one policy sufficient. A UI that started inlining would fail that test rather than fail silently in a browser.
- The policy MUST NOT be relaxed for the documentation. `nosniff` and this CSP are two of the things stopping a browser rendering an API response as HTML.
- The documentation routes are exempt from the limiter because `docsPlugin` is registered _before_ `rateLimitPlugin`, which attaches only to routes registered after it. A page issues several requests to render, and reading the docs MUST NOT spend a caller's allowance. Setting `config: { rateLimit: false }` from an `onRoute` hook does NOT work: the limiter reads that config in its own `onRoute` hook, which runs first, so the write lands too late to be seen.
- `Cross-Origin-Resource-Policy: same-origin` does not conflict with the CORS allowlist: CORP governs no-cors loads, CORS governs `fetch()`.

## When modifying CI or the docker-compose services

- The repo root's `.github/workflows/ci.yml` runs `typecheck`, `lint`, `format:check`, `test`, `build` through `turbo` — cheapest first, each its own step so the failing gate is named in the UI.
- A new gate is a script in this package's `package.json` _plus_ a step in the root workflow, and MUST be runnable locally with the same command.
- Service containers MUST stay pinned to the same majors as `docker-compose.yml` (`postgres:18`, `redis:8`) and MUST declare health options — without them the job races the containers and fails on a spurious connection refused.
- Postgres persists to a volume mounted at `/var/lib/postgresql`, **not** `/var/lib/postgresql/data`: the 18+ images keep the cluster in a major-versioned subdirectory and refuse to start if the inner data dir is mounted directly.

## When editing lint or formatter config

- Linting is oxlint, not ESLint; config lives in `.oxlintrc.json`. Formatting is entirely Prettier's job — oxlint owns no stylistic rules, so there is no separate style ruleset to keep in sync with `.prettierrc`.
- `options.typeAware: true` enables rules needing real type information (`typescript/no-floating-promises`, `no-unsafe-*`, etc.), backed by the `oxlint-tsgolint` devDependency (a Go-based type checker, not `tsc`). oxlint itself calls this experimental — if it misbehaves, the fallback is dropping `typeAware` rather than the whole rule set.
- `new-cap`'s `capIsNewExceptionPattern` covers TypeBox's `Type.*`/`Value.*` calls — they are factories and functions, not constructors, and PascalCase is the library's own API.
- `oxc/no-async-endpoint-handlers` is disabled globally. It assumes an Express `(req, res, next)` handler shape and fires on every Fastify route handler, which is a false positive — Fastify async handlers are the correct, encouraged pattern.
- `promise/no-callback-in-promise` and `promise/always-return` are disabled for `src/utils/rate-limit.ts` only: bridging the promise-based redis client into `@fastify/rate-limit`'s callback-shaped store interface requires exactly the pattern these rules forbid.
- `capitalized-comments` needs `ignoreConsecutiveComments: true` explicitly — without it, oxlint checks every `//` line in a multi-line comment block individually rather than only the first, which this codebase's paragraph-style comments would fail on line two onward.
- A disable directive MUST use oxlint's own syntax and rule names (`// oxlint-disable-next-line typescript/no-floating-promises`), not ESLint's (`@typescript-eslint/no-floating-promises`). oxlint's `respectEslintDisableDirectives` (on by default) means the old ESLint-style form still works today, but it names a plugin this codebase no longer runs — see "When writing commits, comments, or docs" below.
- The editor extension is `oxc.oxc-vscode` — `.vscode/extensions.json` recommends it.

## When writing commits, comments, or docs

- Sentences MUST be short.
- Obligations MUST use RFC 2119 keywords: MUST, SHOULD, MAY.
- Commit subjects MUST be imperative. A body MUST carry only a fact the diff cannot show; otherwise omit it.
- A package MUST NOT be named in `src/`, `tests/`, `CLAUDE.md` or `README.md` unless this system runs it. The question is what runs, not what `package.json` lists. A direct dependency runs. So does a compiler Fastify invokes on its own: `ajv` and `fast-json-stringify` are named deliberately, because a reader cannot find that behaviour under any other name. A removed package does not run, and naming one makes the reader carry a system that is not there — the comment rots the day the next one lands. These files describe the system as it is, to a reader who has never seen anything else. A rule states itself: what a schema accepts, what a setting guards. The numbered spec and plan are the exception — they are dated records of a decision already made.

### Comments

Comments MUST be sparing. One earns its place only where the WHY is non-obvious and a future reader would otherwise be confused or break the code:

- A hidden constraint. "The API requires this header lowercased; the server refuses mixed case."
- A subtle invariant. "MUST run before the subtree is mounted, or the hook attaches to the wrong instance."
- A workaround for a named bug or spec quirk.
- Behaviour that would surprise a competent reader of this code.

One line wherever possible, two at most. Never a paragraph, never a multi-line block, never a docstring with `@param` sections.

A comment MUST sit above the code it describes. There are no end-of-line comments.

Delete these, and never write them:

- A restatement of what the code does. A well-named identifier already says it.
- Narration of a change or its origin: "added to fix #123", "used by the X flow", "previously called Y", "this now handles". That belongs in the commit message, and it rots the day the next change lands.
- A past-tense verb — added, removed, changed. `this.timeout(10_000); // Increase timeout for API calls` says neither what the timeout was nor why this value is right, and a reader cares about neither.
- A section header inside a function body.
- A restated type or signature.
- A TODO or FIXME with no tracked issue and no owner. Fix it now or file it.
- Commented-out code. Delete it; git remembers.

A regression note MUST be written as the rule the regression broke, in the present tense — not as an account of the behaviour that used to happen.

Comments MUST begin with a capital letter; oxlint's `capitalized-comments` rejects otherwise. That also refuses a comment opening on a lowercase identifier, so lead with a word rather than with `ajv` or `parseEnv`.
