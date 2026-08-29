# ADR-0002: Validate with JSON Schema, built with TypeBox

## Status

Accepted. Supersedes [ADR-0001](0001-validate-with-zod-not-json-schema.md).

## Date

2026-08-29

## Context

ADR-0001 kept Zod and rejected JSON Schema. It named three conditions for re-opening the
decision. Two have since occurred.

- **"Serialization appears in a real profile of a real workload."** It has been measured. See
  the numbers below.
- **"`@fastify/swagger` integration proves awkward in practice."** It is. `jsonSchemaTransform`
  drops `.refine()` silently, so generated OpenAPI would claim an empty `PATCH` body is valid.
  The documentation is a lossy projection of the schema, and the loss is quiet.

Two further facts were established that ADR-0001 did not have.

**Its central objection was wrong.** ADR-0001 rejected JSON Schema because "TypeScript types
must come from somewhere. Either they are hand-written beside each schema, where they drift
silently, or they are inferred with `json-schema-to-ts`, which needs `as const satisfies
JSONSchema` on every schema". It considered only those two options. TypeBox is a third:
`Type.Object({...})` evaluates to a plain JSON Schema object, and `Static<typeof schema>`
infers the type from it. Neither hand-written types nor `as const` ceremony is required. A
spike compiled clean under `--strict` on TypeScript 6, with `@ts-expect-error` directives
proving the inference is real rather than `any`.

**ADR-0001 argued from scale it was told not to argue from.** Its context section rests on "It
currently serves one hotel" and "low request volume". The project's standing direction is to
design as though there could be thousands of hotels. That premise is withdrawn, and with it
the reasoning it supported.

## Decision

Validate and serialize with JSON Schema. Build the schemas with TypeBox and type routes with
`@fastify/type-provider-typebox`. Remove `zod` and `fastify-type-provider-zod`.

This restores Fastify's native path: `ajv` compiles validation, `fast-json-stringify` compiles
serialization, and the schema object is itself the OpenAPI fragment.

## Evidence

Measured with `app.inject`, each variant in its own process, 30,000 requests after a 3,000
warm-up, three repeats. Separate processes matter: running both in one process contaminates
the JIT and reverses the result.

| Path                      | Zod                    | TypeBox                | Difference      |
| ------------------------- | ---------------------- | ---------------------- | --------------- |
| `GET` list, 50-row page   | 149 µs CPU, 11,000 rps | 131 µs CPU, 13,900 rps | +25% throughput |
| `POST` body, two integers | 34 µs CPU, 48,500 rps  | 34 µs CPU, 48,100 rps  | none            |

The gain is entirely in serialization, and it is worth about 12% of request CPU on a list
endpoint. Validation of a small body is a tie: Zod 4 is as fast as `ajv` there. An earlier
statement in this project's history implied a win on both paths. That was wrong, and this ADR
records the narrower claim the measurement supports.

## Alternatives considered

### Keep Zod, patch the documentation gap with `.meta()`

- **Pros:** no migration.
- **Cons:** every rule `jsonSchemaTransform` cannot express needs a hand-written patch that
  restates it. The patch and the rule are two sources for one fact, and nothing fails when they
  disagree -- the documentation simply becomes wrong.
- **Rejected because** it maintains a translation layer to work around a translation layer,
  and leaves the serialization cost in place.

### JSON Schema as object literals with `json-schema-to-ts`

- **Pros:** no schema-building library at all.
- **Cons:** `as const satisfies JSONSchema` on every schema, and inference degrades on complex
  ones. This is the option ADR-0001 evaluated and reasonably disliked.
- **Rejected because** TypeBox gives the same artifact without the ceremony.

### A hybrid: Zod for input, JSON Schema for responses

- **Pros:** recovers `fast-json-stringify`, which the measurement shows is the whole gain.
- **Cons:** two schema languages in one route file, and the API documentation is still
  generated from Zod for every parameter and body.
- **Rejected because** it buys the performance and none of the documentation fidelity, at the
  cost of doubling the concepts in every route.

## Consequences

### `removeAdditional` MUST be set to `false`

Fastify's `ajv` defaults are `coerceTypes: 'array'`, `useDefaults: true` and
**`removeAdditional: true`**. Under that default, `additionalProperties: false` strips an
unknown key and answers 200 instead of rejecting:

```text
fastify default            POST {number:1, hotelId:'x'} -> 200 {"received":{"number":1}}
removeAdditional: false    POST {number:1, hotelId:'x'} -> 400
```

Every strictness guarantee in this codebase depends on the rejection, so
`ajv: { customOptions: { removeAdditional: false } }` is not optional. A 400 that becomes a
silent ignore is the failure this note exists to prevent.

### Coercion is per request part, and MUST stay that way

Fastify's `ajv` defaults include `coerceTypes: 'array'`, and one validator configuration serves
every part of a request. That is right for a query string, a path segment and a header, which
carry only text: without it no schema would accept `?limit=50`. It is wrong for a JSON body,
which already has real types. Applied there it rewrites what the caller sent rather than
refusing it -- `{"name": 42}` becomes the hotel name `"42"`, and `{"number": true}` becomes room
number 1.

So `buildApp()` supplies `schemaController.compilersFactory.buildValidator`, which builds two
`ajv` instances and picks by `httpPart`: coercion on for everything except `body`.

The schema-controller form is used rather than `setValidatorCompiler` because it receives the
schemas registered with `addSchema`. None exist today; a `$ref` added later would otherwise
fail to resolve, silently.

This was missed for the whole of spec 0004 and found only by reading Fastify's own guidance to
"evaluate its behavior and verify if it meets the project requirements". A differential sweep
of 34 hostile bodies against the old validator and the new one found 11 divergences, all
coercion; the split reduces that to the one deliberate difference. `tests/utils/errors.test.ts`
guards the configuration, and `hotels`, `rooms` and `auth` each guard it at a real route.

### Validation errors no longer echo the caller's key

Zod names the offending key in the message, so an error was attacker-influenced text. `ajv`
does not:

```text
zod  Unrecognized key: "<img src=x onerror=alert(1)>"
ajv  body must NOT have additional properties
```

This shrinks the surface described in `CLAUDE.md` under "What the frontend inherits". The rule
that a frontend MUST NOT render an error message as HTML still stands -- defence in depth --
but the message is no longer a carrier.

### `.trim()` has no standard keyword

One schema uses it: `hotels.name`. `ajv-keywords` offers a `transform` keyword, but it is
non-standard and invisible to OpenAPI tooling, which reproduces the problem this ADR is
solving. Instead:

- `pattern: '\\S'` rejects a blank or whitespace-only name. Validation parity is exact, and
  unlike `.trim().min(1)` it _documents_ the rule in the generated schema.
- The service trims before writing. Normalising a value is not validating it, and doing it
  where the write happens says so.

One deliberate behaviour change: `maxLength` now applies before trimming, so a 258-character
name with two leading spaces is refused rather than silently truncated to fit. Refusing is the
better answer.

### Accepted costs

- **No value transforms in schemas.** JSON Schema validates; it does not rewrite. Normalisation
  moves to services, where it is explicit.
- **A migration.** 12 files import `zod`, 6 import the provider, 17 route schema blocks, 5
  schema files, and 8 test files assert on 400s.

### Benefits

- **The schema is the documentation.** No translation, so no fidelity gap and no `.meta()`
  patches. `.refine()` becomes `minProperties: 1`, a standard keyword.
- **Compiled validation and serialization**, worth 12% of request CPU on list endpoints.
- **No runtime adapter.** `@fastify/type-provider-typebox` ships types only, so a Fastify major
  no longer waits on an adapter release.
- **One schema language**, and it is a portable standard artifact.

## Revisit this if

- TypeBox stops tracking JSON Schema, or its inference degrades on a schema this project needs.
- A rule appears that JSON Schema genuinely cannot express, rather than one it expresses
  differently.
