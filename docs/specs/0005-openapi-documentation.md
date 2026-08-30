# Spec 0005: OpenAPI documentation

**Status:** implemented on `feat/openapi-documentation`, awaiting review. Ten of the twelve
acceptance items are met. The two open ones are named below, and both are manual checks.
**Depends on:** 0004, which landed. A TypeBox schema _is_ a JSON Schema object, so there is
nothing to translate and nothing to patch. Spec 0004 named this as the work it cleared the way
for.

## Why

The description of this API already exists. Every one of the 17 routes declares its params,
body, querystring and every error status it can answer. Nothing publishes it.

So the same facts are written twice. `docs/postman/hotel-api.postman_collection.json` is
maintained by hand, and `CLAUDE.md` carries a rule that its URLs MUST be updated with the
routes -- a rule that holds only while someone remembers. A route renamed on a Friday leaves a
collection that reports a 404 as though it were the API's answer.

Generation removes the second copy. A client gets one description, and it is the one the
server enforces.

## Scope

| Surface                                    | Count |
| ------------------------------------------ | ----- |
| Routes to document                         | 17    |
| Route files needing tags and summaries     | 5     |
| Inlined `errorResponseSchema` entries      | 66    |
| Routes answering 204 with `Type.Null()`    | 3     |
| Handwritten Postman requests to be deleted | 34    |

Out of scope: any change to a route's URL, its status codes, or its request and response
bodies -- except the 204 body in R4. No new endpoints. No generated Postman collection is
committed to this repository (R6).

A path placeholder's name is not a route's URL. The same requests match either way, so renaming
`{id}` to `{roomId}` is in scope and was done: a generated variable called `id` sitting beside
`hotelId` is a trap for whoever fills it in. Normalising a collection's trailing slash is a URL
change -- it stops serving `/v1/hotels/` -- so it is out, and a later spec MAY take it.

## Requirements

### R1 -- The document is generated, never written

`@fastify/swagger` reads the schemas the routes already declare. No route's schema is restated
for documentation, and no schema is edited to suit the generator. If the generated document is
wrong, the route's schema is wrong.

The document MUST be served as JSON at a stable path, and that path is the only input Postman
needs.

### R2 -- Every route carries a tag and a summary

Without tags the document is a flat list of 17 operations, and an imported collection is a
flat list of 17 requests. Tags group them: `Health`, `Auth`, `Hotels`, `Rooms`, `Users`.

- Every route MUST declare `tags` and `summary`.
- A route MUST declare `description` where its behaviour is not evident from its path. The two
  that need one: `me` as a hotel id, and another tenant's hotel answering 404 rather than 403.

### R3 -- `errorResponseSchema` becomes one shared component

It is inlined into 66 route response maps today, so a generated document would carry 66 copies
of one object. ADR 0002 records this as belonging to this work; the figure of 42 it quotes
predates the 429 and 400 declarations that landed since.

- The schema MUST be registered with `addSchema()` under an `$id` and referenced by `$ref`.
- Runtime behaviour MUST NOT change. `buildValidator` is built through the schema controller,
  so a registered schema reaches both ajv instances.
- `tests/utils/errors.test.ts` pins the wire shape of a 400 and a 429 against real routes. It
  MUST pass unchanged. This requirement fails quietly: `fast-json-stringify` drops what the
  schema does not declare, so a `$ref` that resolves to nothing truncates every error body
  rather than erroring.

### R4 -- A 204 documents an empty response

Three routes declare `204: Type.Null()`: `DELETE /v1/hotels/{hotelId}`,
`DELETE /v1/hotels/{hotelId}/rooms/{roomId}` and `POST /v1/auth/logout`. Fastify sends no body
for a 204 whatever the schema says. The null is there because the type provider derives the
codes `reply.code()` accepts from the response map, so omitting 204 makes `reply.code(204)` a
type error.

The generated document MUST show a 204 with no content, and each MUST carry a description.

Carried from `docs/plans/0004-json-schema-validation.md`, which deferred it here. A probe run
before planning found the obligation already met: `Type.Null()` documents as a description with
no `content` key. This requirement therefore adds a description and a test, not a schema
change.

### R5 -- The session cookie and the CSRF token are declared

An imported collection that does not send them gets a 401 on every route and a 403 on every
mutation. The document MUST declare both:

- The session cookie, `sid`, as a cookie security scheme.
- `X-CSRF-Token` as an API key in a header.
- `auth/register` and `auth/login` as the two routes exempt from the token, because there is no
  session to protect yet.

### R6 -- Postman is a consumer, not an artifact

`docs/postman/` is deleted. Postman imports the OpenAPI document directly, so no converter is
added as a dependency and no generated collection is committed.

What is lost is recorded here rather than discovered later. The handwritten collection is not
an endpoint reference: it is a 34-request ordered walkthrough with 95 script lines, numbered
`1. Auth` through `6. Tenant isolation`, chaining a captured `csrfToken` and `hotelId` between
requests, and re-sending the same paths as a second tenant. Generation produces 17 requests,
no ordering, no scripts and no negative cases.

Those assertions are already pinned by the suite -- `another hotel room cannot be read`,
`cannot be patched`, `cannot be deleted`, `404s for a hotel that does not exist`, and
`tests/routes/hotels/hotels.operator-traversal.test.ts` for the operator's reach. What goes is
manual reproduction of an isolation case, not its coverage.

### R7 -- Swagger UI is served, and helmet is configured for it

`@fastify/helmet` runs with its defaults, and its default CSP blocks the inline styles and
scripts Swagger UI serves.

- A CSP MUST be configured for the documentation routes only. The global policy MUST NOT be
  relaxed to accommodate them.

  As built, none was needed. `@fastify/swagger-ui` serves no inline script, and helmet's default
  `style-src` already carries `'unsafe-inline'`; all seven subresources are same-origin and
  permitted by `default-src 'self'`. The requirement inverted into a test that the two paths
  carry the **same** header. A policy never relaxed cannot leak.

- The documentation routes SHOULD set `config: { rateLimit: false }`. A UI page issues several
  requests to render, and spending a caller's allowance to read the docs is not the intent of
  the limiter.

### R8 -- Production exposure is a decision, not a default

Serving the document publishes the full shape of the API: every path, every parameter, every
error code. That is the point in development and a choice in production.

- Exposure MUST be gated on a new variable, declared in the TypeBox schema in `src/utils/env.ts`
  and in `.env.example`.
- It MUST default to served outside production and absent under `NODE_ENV=production`.
- Absent means the route is not registered, not that it answers 403. An unregistered path
  reports nothing about what it would have served.

### R9 -- Documentation follows

- `CLAUDE.md`'s project map MUST drop the `docs/postman/` entry, and the rule that its URLs
  MUST be updated with the routes goes with it.
- Its helmet note MUST become a statement of the CSP that is configured, not a warning about
  what would break.
- "When adding a route or resource" MUST require a tag and a summary on every route.
- The new variable from R8 MUST appear in "When adding or reading configuration".

## Acceptance

- [x] `yarn typecheck`, `yarn lint`, `yarn format:check`, `yarn test`, `yarn build` all pass.
- [x] Every suite still passes when run alone.
- [x] The served document parses as OpenAPI 3 and carries all 17 routes (R1).
- [x] Every operation has a tag and a summary; the document renders as five groups, not one
      flat list (R2).
- [x] The error object appears once under `components/schemas` and is referenced by `$ref`
      (R3).
- [x] `tests/utils/errors.test.ts` passes with no edit to its assertions (R3).
- [x] The three 204 operations document no response content (R4).
- [ ] Swagger UI renders with no CSP violation reported in the browser console (R7). _Proven
      by header and subresource analysis; not loaded in a browser._
- [x] A request to a route outside `/docs` still carries the global CSP (R7).
- [ ] Importing the document into Postman produces a collection that can register, log in and
      create a hotel without a request being edited by hand (R5, R6). _Not run; the delete was
      authorised without it._
- [x] `docs/postman/` is absent, and no file in `src/`, `tests/`, `CLAUDE.md` or `README.md`
      refers to it (R6, R9).
- [x] The documentation routes are unregistered under `NODE_ENV=production` with the default
      configuration, and a test asserts it (R8).

## Risks

- **The shared error schema fails open.** R3 changes the serialization path for 66 response
  maps at once, and a `$ref` that does not resolve truncates a body rather than raising. The
  existing error tests are the only thing between that and a client reading an empty 400.
- **The scenario collection is not recoverable from the document.** R6 is a deliberate trade,
  taken with the coverage argument above. Rebuilding the walkthrough later means writing it by
  hand again.
- **CSP scope.** A policy configured globally rather than per route would relax the header on
  every JSON response, which is one of the two things stopping a browser rendering a response
  as HTML.
- **Exposure under a misread environment.** R8's gate is read once at boot. A wrong value
  publishes the API's shape rather than failing loudly, which is the same failure mode as R3.
