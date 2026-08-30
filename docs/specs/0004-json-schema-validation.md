# Spec 0004: Validate with JSON Schema

**Status:** implemented on `feat/json-schema-validation`; landed on `main` 2026-08-29. Its plan
is archived at `docs/plans/0004-json-schema-validation.md`, which carries the completion record.
The acceptance list below was never ticked.

## Why

[ADR-0002](../decisions/0002-validate-with-json-schema-via-typebox.md) reverses ADR-0001 and
adopts JSON Schema, built with TypeBox. This spec is that migration.

Three outcomes justify it, and all three were measured rather than assumed:

1. **Serialization costs 12% of request CPU.** A 50-row list page serves at 11,000 rps under
   Zod and 13,900 rps under `fast-json-stringify`. Body validation is a tie, so the gain is
   real but narrower than once claimed.
2. **Generated documentation stops being a lossy projection.** A TypeBox schema _is_ a JSON
   Schema object, so there is nothing to translate and nothing to patch. `.refine()` becomes
   `minProperties: 1`, a standard keyword.
3. **The runtime adapter goes away.** `@fastify/type-provider-typebox` ships types only.

This MUST land before spec 0005 (OpenAPI documentation). Generating docs from Zod and then
migrating would do that work twice.

## Scope

| Surface                                     | Count |
| ------------------------------------------- | ----- |
| Files importing `zod`                       | 12    |
| Files importing `fastify-type-provider-zod` | 6     |
| `*.schema.ts` files                         | 5     |
| Route blocks declaring a `schema`           | 17    |
| Test files asserting a 400                  | 8     |

Out of scope: OpenAPI generation, the Postman collection, and any change to a route's URL,
status codes, or response body.

## Requirements

### R1 -- Behaviour is preserved exactly

Every route MUST accept and reject exactly what it accepts and rejects today, with the same
status code. The test suite is the contract: it MUST pass unchanged except where R6 names a
deliberate difference.

### R2 -- `removeAdditional` MUST be disabled

`buildApp()` MUST construct Fastify with:

```ts
ajv: {
  customOptions: {
    removeAdditional: false;
  }
}
```

Fastify defaults this to `true`, under which `additionalProperties: false` **silently strips**
an unknown key and answers 200. Every `.strict()` guarantee in this codebase depends on the
rejection instead.

This MUST carry a test that a body with an unknown key is refused with 400. Without one, a
regression here is invisible: the route keeps working and merely stops enforcing.

### R3 -- Each Zod construct maps as follows

| Today                                  | Becomes                                                                             |
| -------------------------------------- | ----------------------------------------------------------------------------------- |
| `z.object({...}).strict()`             | `Type.Object({...}, { additionalProperties: false })`                               |
| `z.uuid()`                             | `Type.String({ format: 'uuid' })`                                                   |
| `z.email().max(256)`                   | `Type.String({ format: 'email', maxLength: 256 })`                                  |
| `z.iso.datetime()`                     | `Type.String({ format: 'date-time' })`                                              |
| `z.number().int().positive()`          | `Type.Integer({ exclusiveMinimum: 0 })`                                             |
| `z.union([z.literal('me'), z.uuid()])` | `Type.Union([Type.Literal('me'), Type.String({ format: 'uuid' })])`                 |
| `.partial().refine(non-empty)`         | `Type.Partial(schema, { minProperties: 1 })`                                        |
| `z.coerce.number()`, `z.stringbool()`  | plain `Type.Integer` / `Type.Boolean`; ajv's `coerceTypes` handles the query string |
| `.default(x)`                          | `{ default: x }`; ajv's `useDefaults` applies it                                    |
| `T.nullable()`                         | `Type.Union([T, Type.Null()])`                                                      |
| `z.void()` (the 204)                   | omit the response schema                                                            |
| `z.infer<typeof S>`                    | `Static<typeof S>`                                                                  |

`paginationQuerySchema`'s `limit` MUST keep `minimum: 1`, `maximum: 100` and `default: 50`, and
the query object MUST stay `additionalProperties: false` so `offset` is still a 400.

`pageResponseSchema` MUST stay generic, as `<T extends TSchema>(item: T) => Type.Object({...})`.

### R4 -- `hotels.name` keeps its rule and loses its transform

JSON Schema validates; it does not rewrite. So:

- The schema becomes `Type.String({ minLength: 1, maxLength: 256, pattern: '\\S' })`. The
  pattern rejects a blank or whitespace-only name, which is what `.trim().min(1)` did, and
  unlike `.trim()` it says so in the generated schema.
- `hotels.service.ts` MUST trim the name before writing it. Normalising a value is not
  validating it.
- `ajv-keywords`' `transform` keyword MUST NOT be used. It is non-standard and invisible to
  OpenAPI tooling, which is the problem this migration exists to remove.

### R5 -- `zod` is removed entirely, `env.ts` included

`src/utils/env.ts` MUST be migrated too, so the codebase carries one schema language. Its
`.transform()` calls become plain functions applied after validation, consistent with R4:

```ts
const value = Value.Convert(schema, Value.Default(schema, Value.Clean(schema, { ...process.env })));
Value.Assert(schema, value);
```

That composition is required: `Value.Parse`'s pipeline argument does not apply defaults the way
the operations do individually.

`CORS_ORIGINS` and `TRUST_PROXY` MUST keep their current parsed shapes (`string[]`, and
`boolean | string[]`). A missing `DATABASE_URL` or `REDIS_URL` under `NODE_ENV=production` MUST
still fail at boot.

`package.json` MUST end with no `zod` and no `fastify-type-provider-zod`, and with
`typebox` and `@fastify/type-provider-typebox` added. Note the package is `typebox` (v1), not
`@sinclair/typebox` (v0.34) -- `@fastify/type-provider-typebox@6` peers on the former.

### R6 -- Deliberate differences, each tested

Three behaviours change. Each MUST be asserted, so it is a recorded decision rather than drift.

1. **Validation errors no longer echo the caller's key.** Zod answers
   `Unrecognized key: "<img src=x>"`; ajv answers `body must NOT have additional properties`.
   This shrinks the attacker-influenced surface described in `CLAUDE.md`. A test MUST assert
   the hostile key does not appear in the response body.
2. **`maxLength` applies before trimming.** A 258-character name with two leading spaces is now
   refused rather than truncated to fit. Refusing is the better answer.
3. **Error message wording changes throughout.** Any test asserting on a validation _message_
   MUST be rewritten to assert on `statusCode` and `code` instead. `FST_ERR_VALIDATION` is
   unchanged, and it is what a client branches on.

### R7 -- Documentation follows

- `CLAUDE.md`'s "When adding a route or resource" section MUST say JSON Schema, not Zod, and
  MUST reference ADR-0002.
- Its "When handling text a user typed" section MUST record that a 400 no longer echoes the
  key, while keeping the standing rule that a frontend MUST NOT render an error as HTML.
- The `removeAdditional` requirement from R2 MUST appear in "When registering a plugin or
  changing startup and shutdown".

## Acceptance

- [ ] `yarn typecheck`, `yarn lint`, `yarn format:check`, `yarn test`, `yarn build` all pass.
- [ ] `grep -r "zod" src/ package.json` returns nothing.
- [ ] Every suite still passes when run alone.
- [ ] A body with an unknown key returns 400, not a stripped 200 (R2).
- [ ] An empty `PATCH /rooms/:id` body returns 400 via `minProperties` (R3).
- [ ] `?offset=10` on a list endpoint returns 400 (R3).
- [ ] A whitespace-only hotel name returns 400; `"  Seaview  "` is stored as `"Seaview"` (R4).
- [ ] The hostile-name test still round-trips byte for byte (unchanged from today).
- [ ] The three differences in R6 each have a test.

## Risks

- **Silent strictness loss.** R2 is the whole risk of this migration: it fails open, not
  closed, and looks fine. Its test is not optional.
- **Coercion differences on the query string.** ajv coerces `'true'`/`'false'` to boolean and
  numeric strings to numbers. Anything outside that is a 400 rather than a silent pass.

  This was first written as "covers `z.stringbool()` and `z.coerce.number()`", and that the
  existing pagination tests covered the difference. Both were wrong. `z.stringbool()` also
  accepted `1`, `yes`, `on` and their negatives, so `?includeTotal=1` became a 400; no test
  asserted any of those spellings, so nothing failed. The ADR that recorded this narrowing
  (`docs/decisions/0002`) has since been deleted; `rooms.test.ts` still pins it.
