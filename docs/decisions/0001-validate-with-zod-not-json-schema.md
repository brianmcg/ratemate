# ADR-0001: Validate with Zod rather than JSON Schema

## Status

Superseded by [ADR-0002](0002-validate-with-json-schema-via-typebox.md).

## Date

2026-08-29

## Context

Fastify's documentation recommends JSON Schema for validation and serialization, and that is
its native path: `ajv` compiles a JSON Schema into a specialised validation function, and
`fast-json-stringify` compiles one into a specialised serializer. Much of Fastify's
performance reputation rests on those two compiled paths.

This project instead registers `fastify-type-provider-zod`, replacing **both** compilers:

```ts
server.setValidatorCompiler(validatorCompiler);
server.setSerializerCompiler(serializerCompiler);
```

That choice was made when the project was scaffolded and had never been examined. It is being
recorded now, before more routes are added, because reversing it gets more expensive with
every schema written.

The application is a hotel pricing API. Its own deployment notes describe it as low request
volume, where "the value is in the booking data and the pricing model, not in serving
traffic". It currently serves one hotel.

## Decision

Keep Zod. Do not migrate to JSON Schema.

## Alternatives considered

### JSON Schema with `ajv` and `fast-json-stringify` (Fastify's default)

- **Pros:** the native path, no adapter to keep compatible; compiled validation and
  serialization; a standard with wide tooling, including first-class OpenAPI.
- **Cons:** TypeScript types must come from somewhere. Either they are hand-written beside
  each schema, where they drift silently, or they are inferred with `json-schema-to-ts`, which
  needs `as const satisfies JSONSchema` on every schema and degrades on complex ones.
- **Rejected because** the type inference this project relies on would become ceremony, and the
  throughput gained is on a path that is not this application's bottleneck.

It is worth stating plainly what JSON Schema _can_ do, since the argument is often overstated:
`ajv`'s `coerceTypes` handles query-string coercion, `oneOf` expresses the `me`-or-uuid union,
and `ajv-keywords` adds a `transform` keyword that can trim. Every validation rule here is
expressible. The difference is ergonomics and package count, not capability.

### A hybrid: Zod for input, JSON Schema for responses

- **Pros:** recovers `fast-json-stringify` for serialization, which is where the larger gap is.
- **Cons:** two schema languages for one route, and the response shape stops being derived from
  the same source as the handler's return type.
- **Rejected because** it doubles the concepts in every route file to optimise something that
  has never been measured as a problem.

## Consequences

Accepted costs:

- **No `fast-json-stringify`.** Serialization is a Zod parse followed by `JSON.stringify`,
  not a compiled writer. This has not been measured; it is a known cost, not a quantified one.
- **No `ajv` compiled validation.** Zod interprets its schemas.
- **A dependency on `fastify-type-provider-zod`**, which peers on `fastify ^5.5.0` and
  `zod >=4.1.5`. A major of either has to wait for the adapter.
- **OpenAPI needs the adapter's `zod-to-json` helper** rather than passing schemas straight to
  `@fastify/swagger`. The adapter ships it, so this is a step, not a blocker.

Benefits kept:

- **One source of truth.** Params, body and query are typed from the schema, which is why no
  route in this codebase writes a manual generic.
- **Transforms that change the value**, not merely validate it: `.trim()` on a hotel name is
  what stores `"Seaview"` from `"  Seaview  "`, and `.refine()` enforces that a PATCH body is
  not empty.
- **One validation library.** `src/utils/env.ts` already parses configuration with Zod.

## Revisit this if

- Serialization appears in a real profile of a real workload.
- `@fastify/swagger` integration proves awkward in practice.
- `fastify-type-provider-zod` blocks a Fastify or Zod major upgrade for a meaningful period.

None of these is true today. Absent one of them, do not re-open this.

## Superseded

Two of those three conditions occurred, and ADR-0002 records the reversal. Two of this
ADR's arguments were also unsound. It rejected JSON Schema on the assumption that types
must be hand-written or inferred with `as const satisfies JSONSchema`, having not
considered TypeBox; and it argued from serving one hotel at low volume, which is not a
premise this project accepts.
