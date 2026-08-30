# Implementation Plan: Validate with JSON Schema

**Spec:** `docs/specs/0004-json-schema-validation.md`
**ADR:** `docs/decisions/0002-validate-with-json-schema-via-typebox.md` (deleted; see git history)
**Status:** complete. All eight tasks landed on `feat/json-schema-validation`; Checkpoint C
passed 2026-08-29. Reopened the same day for a defect the checkpoint missed -- see **Body
coercion** below -- and closed again once it was fixed and guarded.

## Overview

Eight tasks. Zod and JSON Schema cannot share a Fastify instance -- the Zod validator throws
`Cannot read properties of undefined (reading 'run')` when handed a plain schema -- so the
naive migration is one 12-file commit. This plan avoids that.

Fastify's compilers are per-instance and inherited. A child plugin MAY set its own. So Task 1
moves the Zod compilers **down** into each route plugin and leaves the root on Fastify's
default `ajv`. After that every module migrates on its own, and the suite is green after each
one.

This was verified before planning, not assumed: a root instance serving one Zod plugin, one
JSON Schema plugin, a nested Zod plugin, and a root JSON Schema probe all compiled and answered
correctly on one instance.

## Architecture decisions

- **The compilers move down before anything else.** That single change is what converts an
  atomic 12-file rewrite into six small ones. It has no effect on behaviour: every route keeps
  the compiler it has today, merely set one level lower.
- **`health` goes first, because it is the only module that imports no shared schema.** It
  proves validation, serialization, type inference and the build end to end on two files. A
  failure there is cheap; the same failure discovered in Task 4 is not.
- **Two shared schemas are duplicated, briefly, and the plan names their execution date.**
  `errorResponseSchema` has four consumers and `paginationQuerySchema` has three, so a TypeBox
  copy MUST live beside the Zod one until the last consumer moves. Task 5 deletes the
  pagination pair, Task 6 the error pair. `hotelScopeParametersSchema` is never duplicated: its
  only two consumers both migrate in Task 4.
- **Rooms and hotels migrate together.** `roomParametersSchema` extends the scope schema, and
  `roomRoutes` is registered inside the hotels subtree, so it inherits that plugin's compiler.
  Splitting them would need both a third duplicated schema and a temporary compiler shim, to
  save one file.
- **Task 3 writes tests that pass before the code changes.** Nothing today asserts that
  `"  Seaview  "` is stored trimmed, or that `"   "` is refused. Zod does both. Those tests are
  written while Zod still satisfies them, so they become the contract Task 4 MUST preserve
  rather than a description of whatever it produces.
- **`removeAdditional` is guarded in Task 1, not at the end.** It is the one failure in this
  migration that fails **open**: the route keeps working and silently stops enforcing. Until
  Task 6 nothing else covers it. The strict-body tests in `auth.test.ts` look like they would,
  but `auth` validates with zod until Task 6, and `removeAdditional` is an `ajv` option -- so
  they are blind to it. That was verified by reverting the option: only the two new tests go
  red. The guard MUST therefore be explicit from the start.

## Dependency graph

```text
T1 compilers into plugins + removeAdditional guard   (no behaviour change)
     │
     ├── T2 health .............. proving ground, imports nothing shared
     │
     └── T3 hotel-name tests .... pass on zod today, become task 4's contract
              │
         T4 shared schemas + hotels + rooms
              │   scope: converted, zod copy deleted
              │   pagination + errors: typebox copy added beside zod
              │
              ├── T5 users ...... deletes the zod pagination schemas
              │        │
              │   T6 auth ....... deletes the zod errorResponseSchema
              │        │
              │   T7 env.ts + remove zod from package.json
              │        │
              │   T8 docs, archive the plan
```

---

## Phase 1: Enabling

### Task 1: Move the Zod compilers into the route plugins

**Description:** Add the TypeBox packages. Take `setValidatorCompiler` and
`setSerializerCompiler` off the root instance and set them inside `healthRoutes`, `authRoutes`,
`hotelRoutes` and `userRoutes`. `roomRoutes` needs none: it is registered inside the hotels
subtree and inherits from it. Set `removeAdditional: false`. No schema changes.

`tests/utils/errors.test.ts` registers `/__validates` with a Zod schema on the **root**
instance, which no longer has a Zod compiler. That probe MUST become TypeBox, and it is where
this task's new assertions live.

**Acceptance criteria:**

- [ ] `typebox` and `@fastify/type-provider-typebox` are dependencies. The package is `typebox`
      (v1), not `@sinclair/typebox` (v0.34); the provider peers on the former.
- [ ] `buildApp()` passes `ajv: { customOptions: { removeAdditional: false } }` and sets no
      compilers.
- [ ] The four route plugins each set both Zod compilers as their first statements.
- [ ] A new test asserts a JSON Schema route refuses an unknown body key with 400, naming
      `removeAdditional` in a comment as the reason it exists (R2).
- [ ] A new test asserts the 400 body does not contain the caller's key, using
      `<img src=x onerror=alert(1)>` as that key (R6.1).

**Verification:**

- [ ] `yarn test` green. Test count rises by exactly 2.
- [ ] `yarn typecheck`, `yarn lint`, `yarn format:check`, `yarn build`.
- [ ] Reverting only the `removeAdditional` line turns **both** new tests red, and nothing
      else. Confirm by hand; do not commit it. No existing test covers this at Task 1: every
      real route still validates with zod, which `removeAdditional` does not reach.

**Dependencies:** None.

**Files likely touched:** `package.json`, `yarn.lock`, `src/app.ts`,
`src/routes/{health,auth,hotels,users}/*.routes.ts`, `tests/utils/errors.test.ts`

**Estimated scope:** Medium. Eight files, two lines each.

---

### Task 2: Migrate health to TypeBox

**Description:** Convert `health.schema.ts` and `health.routes.ts`, and delete that plugin's
Zod compilers. `health` imports no shared schema, so it migrates alone. This is the proving
ground for the whole mechanism.

**Acceptance criteria:**

- [ ] `z.enum([...])` becomes `Type.Union([Type.Literal(...), ...])`; `z.literal('ok')` becomes
      `Type.Literal('ok')`.
- [ ] `healthRoutes` sets no compiler and imports nothing from `zod`.
- [ ] `/health/live` and `/health/ready` return byte-identical bodies to today.
- [ ] Both routes keep `config: { rateLimit: false }`.

**Verification:**

- [ ] `yarn test` green, count unchanged.
- [ ] `tests/routes/health/` passes when run alone.
- [ ] `yarn build`, then `node dist/index.js` serves `/health/live`. This is the first proof
      that `fast-json-stringify` compiles under the built output, not only under `tsx`.

**Dependencies:** T1.

**Files likely touched:** `src/routes/health/health.schema.ts`,
`src/routes/health/health.routes.ts`

**Estimated scope:** Small.

---

## Phase 2: Pin the behaviour that is about to change

### Task 3: Test hotel-name normalisation before it moves

**Description:** `z.string().trim().min(1)` both rejects a blank name and stores a trimmed one.
Nothing asserts either. Write those tests now, while Zod still satisfies them, and move the
trim into `hotels.service.ts`. Both changes are invisible today. That is the point: they make
Task 4's schema change provable rather than merely plausible.

**Acceptance criteria:**

- [ ] A test asserts `POST /v1/hotels` with `"  Seaview  "` stores and returns `"Seaview"`,
      reading the row back from the database rather than trusting the response.
- [ ] A test asserts the same for `PATCH`.
- [ ] Whitespace-only rejection is already covered. Both `rejects an empty name` and
      `rejects an empty rename` send `' '`. Strengthen those with a database assertion
      rather than adding near-duplicates.
- [ ] `hotels.service.ts` trims the name on create and on update, through one helper that
      every write of `hotels.name` passes through.
- [ ] `hotelBodySchema` is unchanged in this task.

**Verification:**

- [ ] `yarn test` green with `.trim()` still in the schema. The tests MUST pass before the
      schema changes, or they are not pinning existing behaviour.
- [ ] Removing `.trim()` **alone** turns the two rejection tests red. `.trim().min(1)` was
      doing the blank rejection, so a service trim does not replace it on its own. This
      corrects an earlier claim in this plan that it would.
- [ ] Replacing it with `.min(1).max(256).regex(/\S/v)` -- Task 4's design, since a
      non-anchored regex is exactly a JSON Schema `pattern` -- leaves the whole hotels suite
      green. This is the check that de-risks R4. Confirm by hand; do not commit it.

**Dependencies:** None. MAY run in parallel with T1 and T2.

**Files likely touched:** `src/routes/hotels/hotels.service.ts`,
`tests/routes/hotels/hotels.test.ts`

**Estimated scope:** Small.

---

### Checkpoint A: after Tasks 1-3

- [ ] `yarn typecheck`, `yarn lint`, `yarn format:check`, `yarn test`, `yarn build` all pass.
- [ ] One module serves JSON Schema; the other four still serve Zod; one instance runs both.
- [ ] The `removeAdditional` guard is in place and proven to fail when reverted.
- [ ] Review with Brian before Task 4. It is the largest task and the hardest to unpick.

---

## Phase 3: The migration

### Task 4: Shared schemas and the hotels tree

**Description:** The core of the work. Convert `hotelScopeParametersSchema` outright, add
TypeBox versions of the pagination and error schemas beside the Zod ones, and migrate both
`hotels` and `rooms`.

**Acceptance criteria:**

- [ ] `scope.ts` exports only the TypeBox `hotelScopeParametersSchema`. `me`-or-uuid becomes
      `Type.Union([Type.Literal('me'), Type.String({ format: 'uuid' })])`, and its Zod version
      is deleted in this task.
- [ ] `pagination.ts` and `errors.ts` each export a TypeBox schema **alongside** the Zod one.
      Both files carry a comment naming the task that deletes the Zod copy: T5 and T6.
- [ ] `pageResponseSchema` stays generic: `<T extends TSchema>(item: T) => Type.Object({...})`.
- [ ] `PaginationQuery` stays the zod inference until Task 5. `exactOptionalPropertyTypes`
      makes zod's `cursor?: string | undefined` and TypeBox's `cursor?: string` distinct, and
      users still passes the zod shape. The wider type accepts both.
- [ ] `paginationQuerySchema` keeps `minimum: 1`, `maximum: 100`, `default: 50` and
      `additionalProperties: false`.
- [ ] `roomUpdateBodySchema` becomes `Type.Partial(roomBodySchema, { minProperties: 1 })`. The
      `.refine()` is deleted, not translated.
- [ ] `hotelBodySchema`'s name becomes
      `Type.String({ minLength: 1, maxLength: 256, pattern: '\\S' })`, with no `.trim()`.
- [ ] `z.void()` is deleted. The 204 is declared `Type.Null()`, **not** omitted as this plan
      first said: the type provider derives the codes `reply.code()` accepts from the response
      map, so omitting 204 makes `reply.code(204)` a type error. `Type.Void()` is not an
      option either -- it emits `{"type":"void"}`, which Fastify refuses at boot. Both deletes
      were verified to send an empty body with no content-length regardless, so this is a
      documentation wrinkle only, and spec 0005 MUST emit it as an empty response.
- [ ] Neither plugin sets a compiler, and neither imports `zod`.

**Verification:**

- [ ] `yarn test` green, count unchanged from Checkpoint A.
- [ ] `?offset=10` returns 400 on both list endpoints.
- [ ] An empty `PATCH /rooms/:id` body returns 400.
- [ ] The hostile-name test still round-trips byte for byte.
- [ ] Task 3's normalisation tests still pass, now against `pattern` plus a service trim. This
      combination was already proven green in Task 3 by simulating it with a zod regex.
- [ ] A cursor issued by `/hotels` is still refused by `/rooms` with `ERR_INVALID_CURSOR`.
- [ ] Each of `tests/routes/hotels/` and `tests/routes/rooms/` passes when run alone.

**Dependencies:** T1, T3.

**Files likely touched:** `src/routes/scope.ts`, `src/utils/pagination.ts`,
`src/utils/errors.ts`, `src/routes/hotels/{hotels.schema,hotels.routes}.ts`,
`src/routes/rooms/{rooms.schema,rooms.routes}.ts`

**Estimated scope:** Large. Seven files. This is the one task at the top of the range, and it
is deliberate: the alternative split needs a third duplicated schema and a compiler shim to
save one file.

---

### Task 5: Migrate users

**Description:** Convert `users.schema.ts` and `users.routes.ts`. `users` was the last consumer
of the Zod pagination schemas, so delete them.

**Acceptance criteria:**

- [ ] `accountSchema` and `accountListResponseSchema` are TypeBox. `hotelId` becomes
      `Type.Union([Type.String({ format: 'uuid' }), Type.Null()])`.
- [ ] The Zod `paginationQuerySchema` and `pageResponseSchema` are deleted from
      `pagination.ts`, and the comment naming T5 goes with them.
- [ ] `GET /v1/users` keeps `requireAdmin`.
- [ ] `userRoutes` sets no compiler and imports nothing from `zod`.

**Verification:**

- [ ] `yarn test` green, count unchanged.
- [ ] `grep -rn "zod" src/utils/pagination.ts` returns nothing.
- [ ] A non-admin still gets 403 from `GET /v1/users`.

**Dependencies:** T4.

**Files likely touched:** `src/routes/users/{users.schema,users.routes}.ts`,
`src/utils/pagination.ts`

**Estimated scope:** Small.

---

### Task 6: Migrate auth

**Description:** Convert `auth.schema.ts` and `auth.routes.ts`. `auth` was the last consumer of
the Zod `errorResponseSchema`, so delete it. After this task no route module uses Zod.

**Acceptance criteria:**

- [ ] `registerBodySchema` and `loginBodySchema` are TypeBox and keep
      `additionalProperties: false`. `z.email().max(256)` becomes
      `Type.String({ format: 'email', maxLength: 256 })`.
- [ ] `loginBodySchema` stays looser than `registerBodySchema`: no `format`, no `minLength`.
      An account created under an older policy MUST still be able to log in.
- [ ] The Zod `errorResponseSchema` is deleted from `errors.ts`.
- [ ] No file under `src/routes/` imports `zod` or `fastify-type-provider-zod`.

**Verification:**

- [ ] `yarn test` green, count unchanged.
- [ ] Both strict-body tests in `auth.test.ts` still pass: the one refusing a `role` and the
      one refusing a `hotelId`. These are the R2 guard in its most load-bearing form.
- [ ] Login still answers one message for a wrong password and an unknown address.
- [ ] `tests/routes/auth/` passes when run alone.

**Dependencies:** T5.

**Files likely touched:** `src/routes/auth/{auth.schema,auth.routes}.ts`, `src/utils/errors.ts`

**Estimated scope:** Small.

---

### Checkpoint B: after Tasks 4-6

- [ ] All five gates pass.
- [ ] `grep -rn "zod" src/routes/ src/utils/errors.ts src/utils/pagination.ts` returns nothing.
- [ ] `zod` survives only in `src/utils/env.ts`.
- [ ] Every suite passes when run alone.

---

## Phase 4: Removal

### Task 7: Migrate env.ts and remove Zod

**Description:** The last Zod consumer. `env.ts` uses `.transform()` for `CORS_ORIGINS` and
`TRUST_PROXY`, which JSON Schema cannot do. Those become plain functions applied after
validation, consistent with the hotel-name trim in Task 3.

The composition MUST be explicit:

```ts
const parsed = Value.Convert(
  schema,
  Value.Default(schema, Value.Clean(schema, { ...process.env })),
);
Value.Assert(schema, parsed);
```

`Value.Parse`'s pipeline argument does not apply defaults the way the operations do
individually. This was verified.

**Acceptance criteria:**

- [ ] `env` keeps its exact exported shape. `CORS_ORIGINS` is `string[]`; `TRUST_PROXY` is
      `boolean | string[]`.
- [ ] A missing `DATABASE_URL` or `REDIS_URL` under `NODE_ENV=production` still fails at boot.
- [ ] `COOKIE_SECRET` under 32 characters still fails at boot.
- [ ] `PORT=3000` from the environment still arrives as the number `3000`.
- [ ] `zod` and `fastify-type-provider-zod` are removed from `package.json`.
- [ ] The per-plugin compiler lines added in Task 1 are all gone.

**Verification:**

- [ ] `yarn test` green, count unchanged.
- [ ] `grep -rn "zod" src/ package.json` returns nothing.
- [ ] `yarn build && yarn start` boots and serves `/health/ready`.
- [ ] `rm -rf node_modules && yarn install` then `yarn test`, proving nothing depended on a
      stale `zod` still resolvable in the tree.

**Dependencies:** T6.

**Files likely touched:** `src/utils/env.ts`, `package.json`, `yarn.lock`,
`tests/utils/env.test.ts`

**Estimated scope:** Medium.

---

### Task 8: Record the conventions and archive the plan

**Description:** `CLAUDE.md` still tells the next contributor to write Zod (R7).

**Acceptance criteria:**

- [ ] "When adding a route or resource" names JSON Schema and TypeBox, and cites ADR-0002 in
      place of ADR-0001.
- [ ] "When registering a plugin or changing startup and shutdown" carries the
      `removeAdditional: false` requirement and why it fails open.
- [ ] "When handling text a user typed" records that a 400 no longer echoes the caller's key,
      and keeps the standing rule that a frontend MUST NOT render an error as HTML.
- [ ] A note that normalisation belongs in services, because JSON Schema does not transform.
- [ ] `tasks/plan.md` moves to `docs/plans/0004-json-schema-validation.md` with a
      "Deviations as built" section.

**Verification:**

- [ ] `yarn lint` and `yarn format:check` pass over the markdown.
- [ ] No sentence in `CLAUDE.md` still recommends Zod.

**Dependencies:** T7.

**Files likely touched:** `CLAUDE.md`, `tasks/plan.md` -> `docs/plans/`

**Estimated scope:** Small.

---

### Checkpoint C: complete

- [ ] All five gates pass.
- [ ] Every acceptance criterion in `docs/specs/0004-json-schema-validation.md` is met.
- [ ] Test count is Checkpoint A's, unchanged by Tasks 4-8.
- [ ] Ready for review on `feat/json-schema-validation`.

---

## Risks and mitigations

| Risk                                                                              | Impact | Mitigation                                                                                                                                                 |
| --------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `removeAdditional` left at its default silently disables every strict schema      | High   | T1 sets it and tests it, before any schema moves. Four existing tests already fail if it regresses.                                                        |
| A duplicated shared schema drifts from its Zod twin mid-migration                 | Medium | Both copies are deleted within two tasks, and each file names the task that deletes it. The shapes are frozen by R1.                                       |
| `fast-json-stringify` behaves differently under the built output than under `tsx` | Medium | T2 runs `yarn build && node dist/index.js` on the smallest possible module.                                                                                |
| An `ajv` coercion differs from Zod's on the query string                          | Low    | ajv coerces `'true'`/`'false'` and numeric strings; anything else is a 400, not a silent pass. The pagination suite covers it.                             |
| A test asserting validation message text breaks                                   | Low    | Only one does: `errors.test.ts` matches `/number/v`, and ajv answers `body/number must be integer`. Fix by asserting `statusCode` and `code` if it breaks. |

## Open questions

None. The three that mattered were settled by measurement before planning:

- Can Zod and JSON Schema share an instance? No -- the Zod compiler throws on a plain schema.
- Can a child plugin override the compiler, so the migration is incremental? Yes, including a
  nested plugin inheriting from its parent.
- Does TypeBox infer types without `as const satisfies JSONSchema`? Yes, verified under
  `--strict` on TypeScript 6.

---

## Deviations as built

Eight tasks, in the planned order, with the planned dependency graph. Five differences, and one
defect that reached Checkpoint C.

### Body coercion -- an R1 violation the whole plan missed

R1 said every route MUST accept and reject exactly what it accepted before. It did not.

`ajv` coerces types, and Fastify applies one validator configuration to every part of a
request. Coercion is necessary for a query string, which carries only text. Applied to a JSON
body it silently rewrites what the caller sent:

| Body                     | Before | After the migration       |
| ------------------------ | ------ | ------------------------- |
| `{"name": 42}`           | 400    | 201, hotel named `"42"`   |
| `{"name": true}`         | 400    | 201, hotel named `"true"` |
| `{"name": ["a"]}`        | 400    | 201, hotel named `"a"`    |
| `{"number": "5"}`        | 400    | 201, room 5               |
| `{"number": true}`       | 400    | 201, room number **1**    |
| `{"password": 12345678}` | 400    | 201, account created      |

A differential sweep of 34 hostile bodies against both validators found **11 divergences, every
one of them coercion**. The fix -- a `schemaController.compilersFactory.buildValidator` that
uses two `ajv` instances, coercion off for `body` only -- reduces that to **1**, which is the
deliberate trim relocation from Task 3.

Two things are worth recording about how this got through:

- **Every existing test sent a correctly typed body.** 210 tests, five green gates and a
  checkpoint did not touch the case. Coverage of the happy shape is not coverage of the
  contract.
- **It was found by reading Fastify's own documentation**, which says plainly: "Fastify uses a
  custom AJV configuration such as `coerceTypes: 'array'`. Evaluate its behavior and verify if
  it meets the project requirements." Nothing in this plan evaluated it. That sentence was the
  whole finding.

The first guard written for it passed for the wrong reason: `{"email": 42}` coerces to `"42"`,
which then fails the `email` format anyway. The discriminating case is a numeric password that
coerces to a valid string. Each of the four guards was checked by reverting the fix and
confirming it goes red.

### Response serialization is a second R1 exception, and it stands

The sweep above covered request bodies. Reviewing the branch, the response side was diffed too,
and `fast-json-stringify` is more permissive than the zod serializer: a `null` in a
non-nullable field is written as `""`, a stringy number is coerced, and a `Date` where a
date-time string is declared is written as ISO -- all of which the zod serializer answered 500
to. An unexpected extra field is still stripped by both, and a value that cannot be written
still fails as `ERR_INTERNAL` with nothing disclosed.

Unlike the body coercion above, this one is **not fixed**. It is the trade that buys the
throughput this migration was for (see "What the migration bought" below) -- the deleted ADR
recorded it as a consequence rather than a defect. So R1 -- "behaviour is preserved exactly" -- ended up with two exceptions: one
corrected, one accepted and written down. A plan that asserts exact preservation SHOULD name
the parts of the request it actually checked.

### The 204 could not be omitted

The plan said `DELETE` should declare no response schema for its 204. It must declare
`Type.Null()`. The type provider derives the codes `reply.code()` accepts from the response
map, so omitting 204 makes `reply.code(204)` a type error. `Type.Void()` is not an escape
either: it emits `{"type":"void"}`, which Fastify refuses at boot. Both deletes were checked on
the wire and send an empty body with no `content-length`, so this is a documentation wrinkle
only. **Spec 0005 MUST emit it as an empty response rather than a null body.**

### The trim was two rules, not one

The plan claimed that moving the trim into the service and dropping `.trim()` would leave the
suite green. It does not: `.trim().min(1)` both refuses a whitespace-only name and stores a
trimmed one, and only the second moves. Removing `.trim()` alone left empty names acceptable.
Task 3 caught this before Task 4 relied on it, and the fix is the `pattern: '\S'` the spec
already called for. The combination was proven green in Task 3 by simulating it with a
non-anchored zod regex.

### `removeAdditional` was unguarded, not incidentally guarded

The plan said four existing tests already caught a regression. They did not. `auth` still
validated with zod at Task 1, and `removeAdditional` is an `ajv` option, so those tests were
blind to it -- verified by reverting the option, which failed only the two new tests. They
became a real guard at Task 6, verified the same way. Until then the two tests added in Task 1
were the only cover.

### Two consumers the task list did not name

`pagination.ts` also validated the **cursor payload** with zod. It is not a route schema, so no
acceptance criterion mentioned it; Task 5's verification command caught it. It matters more
than a mechanical swap, because `decodeCursor` parses attacker-supplied input: TypeBox checks
`format` by default, so a forged cursor carrying a malformed uuid or timestamp is still refused
with `ERR_INVALID_CURSOR` rather than reaching the query and failing there as a 500. Checked
against eight forgeries.

`xo.config.js` also needed `new-cap` widened to `^(Type|Value)\.`. Without it every schema line
is a lint error.

### One deliberate tightening

`PORT` was `z.coerce.number()`, with no integer constraint, and is now `Type.Integer()`. A
fractional port used to be accepted and handed to `listen()`.

## What the migration bought

- **Serialization**: 12% of request CPU on a 50-row list page, and about 25% more throughput.
  Body validation was a tie, and the ADR records that rather than the broader claim first made.
- **Documentation fidelity**: `.refine()` became `minProperties: 1`, a standard keyword. There
  is no translation step left to lose anything, and no `.meta()` patches to maintain.
- **One less dependency, and no runtime adapter.** A Fastify major no longer waits on one.
- **A smaller error surface**: a 400 names the rule rather than echoing the caller's key.
- **Coverage `env.ts` never had**: 12 tests, on the one file whose failure stops the process.

## What it cost

- 216 tests, up from 194. Test count rose only where behaviour was newly pinned.
- `hotels.name` normalisation moved from the schema to the service, where every write of that
  column MUST now pass through `normalise`.
- The 204 documentation wrinkle above, deferred to spec 0005.
