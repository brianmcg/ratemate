# Implementation Plan: The resource API speaks JSON:API (spec 0020)

## Overview

Implements `docs/specs/0020-json-api.md`. `/v1/hotels` and `/v1/users` move to JSON:API documents,
errors become `errors[]` API-wide, collections gain cursor pagination and per-column filters, and
both admin tables gain a filter input per column and infinite scrolling.

Branch: `feat/json-api`, cut from `fc0961c` — the commit that adds spec 0020 to `main`.

## Architecture decisions

- **No database migration, in any task.** The ordering this needs is `(created_at, id)`, already
  indexed as `hotels_created_id` and `users_created_id`; timestamps are already `precision: 3`, so a
  cursor round-trips exactly. 0003 paid for both and 0017 kept them. Dropping `sort` is what holds
  this true — a sortable column would need its own composite index.
- **Each task spans all three packages.** `packages/schemas`, `apps/api` and `apps/web` share one
  wire shape; splitting a shape change by package leaves the workspace failing to typecheck between
  commits. Same reasoning as the plans for 0017 and 0019.
- **The tasks are ordered so each is independently shippable and reviewable.** Errors first, because
  nothing else depends on them and they touch every route. Then response documents, then request
  documents, then pagination, then filtering. A reviewer reading one commit sees one idea.
- **The flat types survive; the boundary converts.** `Hotel`, `Account` and `HotelWithOwner` stay in
  `packages/schemas` and stay what components name. `apps/web/src/lib/api.ts` gains `deserialize()`
  and `serialize()`, so no component reads `data.attributes.name`. Tasks 2 and 3 therefore change
  almost no component code — which is what makes the big shape change reviewable.
- **Serialization is hand-written, not a library.** The documents must be TypeBox schemas anyway for
  Fastify's validation and for the OpenAPI document 0005 publishes; a library building documents
  outside those schemas would leave the published document describing something other than what
  ships.
- **Pagination and the infinite scroll land in the same commit.** A paginated `/v1/users` behind a
  table that renders one page and says nothing is exactly the confidently-wrong list 0017 objected
  to. The API change and the UI that honours it are one behaviour.
- **New error codes arrive with the feature that raises them**, not in a preparatory batch: an
  `ERROR_CODES` entry nothing throws is a claim the code does not make.
- **Each task is committed before the next begins.**

## Task List

### Phase 1: Errors

- [x] Task 1: every failure answers `errors[]`
  - `packages/schemas/src/errors.ts`: `errorObjectSchema` (`id`, `status`, `code`, `title`,
    `detail`, `source`) and `errorDocumentSchema` (`{ errors: [...] }`) replace
    `errorResponseSchema`. `ERROR_CODES` is unchanged — the vocabulary is the part of 0018 worth
    keeping. `ERROR_SCHEMA_ID` names the document.
  - `apps/api/src/utils/errors.ts`: `errorHandler` and `notFoundHandler` emit one error object —
    `id` from the request id, `status` as a string, `title` from the declared error, `detail` from
    the thrown message. `errorResponse[…]` refs the new `$id`. Fastify's own codes and the rate
    limiter's 429 keep flowing through unchanged.
  - `source.pointer` for a body validation failure (from ajv's `instancePath`), `source.parameter`
    for a rejected query parameter.
  - `apps/api/src/app.ts`: `addSchema` registers the new document.
  - `apps/web/src/lib/api.ts`: `ApiError` reads `errors[0]` — `code` from `code`, `message` from
    `detail`, `requestId` from `id` — and keeps the whole array for a later multi-error change.
    `isErrorResponse` becomes a shape check for `errors` being a non-empty array.
  - `apps/api/tests/utils/errors.test.ts`, `apps/web/tests/lib/api.test.ts`,
    `apps/web/tests/msw/handlers.ts`, and every suite asserting an error body.
  - **Verify:** `pnpm typecheck && pnpm lint && pnpm test && pnpm format:check`, all green
  - **Acceptance:** every 4xx and 5xx across the API — `/v1/auth/login`, `/health` and the resource
    routes alike — answers `{ "errors": [ … ] }` with `id` equal to the request id and `code` from
    `ERROR_CODES`; a 5xx still reports `ERR_INTERNAL` and no driver message

### Phase 2: Response documents

- [x] Task 2: hotels and users answer resource documents
  - `packages/schemas`: resource-object, relationship, `links` and document schemas, each with an
    `$id`. `listResponseSchema`, `List` and `ListOf` are deleted. Flat `Hotel`, `Account`,
    `HotelWithOwner` stay.
  - `apps/api/src/routes/hotels/hotels.schema.ts` and `users/users.schema.ts`: `toHotelResource` and
    `toAccountResource` replace `toHotelResponse` / `toAccountResponse`, beside the shapes they
    produce as `apps/api/CLAUDE.md` requires. `name`/`createdAt`/`updatedAt` become `attributes`;
    `ownerId` becomes `relationships.owner.data` plus `links.related`; `data.links.self` names the
    canonical uuid URL even when the request said `me`.
  - One shared document assembler: primary data plus an `included` array deduplicated by
    `(type, id)`, so forty hotels owned by three accounts carry three users.
  - `?include=owner` keeps its 0019 semantics — it still governs the join, not just the output.
  - `apps/web/src/lib/api.ts`: `deserialize()` flattens a document back into the flat types and
    resolves `included` by `(type, id)` into `owner`. Components are untouched.
  - `apps/api/tests/types.ts` and every route suite; `apps/web/tests/msw/handlers.ts`.
  - **Verify:** as Task 1
  - **Acceptance:** `GET /v1/hotels?include=owner` answers `data[]` of resource objects with owner
    linkage plus an `included` holding each distinct owner once, whose attributes are byte-identical
    to that account's `GET /v1/users/{id}` `data.attributes`; no resource carries `ownerId` as an
    attribute; no password hash anywhere; the admin tables render unchanged

### Phase 3: Request documents

- [x] Task 3: `POST` and `PATCH` take documents, with the identity rules
  - `packages/schemas`: the existing body schemas become the `data` of a request document, keeping
    their field rules — the non-blank `pattern`, the password length. `minProperties: 1` becomes
    "at least one attribute or relationship".
  - `apps/api`: 409 when `data.type` is not the collection's type, or when `data.id` disagrees with
    the URL; 403 for a client-generated `data.id`; 201 carries a `Location` header. `ownerId` in a
    body becomes `relationships.owner.data`, with the `MANAGE_ANY_HOTEL` rules unchanged.
  - `ERROR_CODES` gains `ERR_RESOURCE_TYPE_MISMATCH`, `ERR_RESOURCE_ID_MISMATCH`,
    `ERR_CLIENT_ID_UNSUPPORTED`.
  - `apps/web/src/lib/api.ts`: `serialize()` wraps a flat body as a document; the `admin-api.ts`
    hooks pass the same flat bodies they pass now.
  - **Verify:** as Task 1
  - **Acceptance:** `POST /v1/hotels` with `data.type: "users"` answers 409, with a client-supplied
    `data.id` answers 403, and on success answers 201 with `Location`; `PATCH` naming a different
    `data.id` answers 409; an operator can still create a hotel for another account and reassign an
    owner, and a non-operator still cannot

### Phase 4: Pagination

- [ ] Task 4: cursor pagination, and the tables that scroll
  - `apps/api`: `page[cursor]` and `page[size]` (default 25, max 100 — over-cap is a 400, not a
    clamp) on `GET /v1/hotels` and `GET /v1/users`. Ordering flips to `(created_at DESC, id DESC)`;
    the seek is `(created_at, id) < ($t, $i)`; the query asks for `size + 1` so `links.next` costs
    no second statement. `links.next` is a full URL, `null` on the last page.
  - Cursor encode/decode: base64url of `{"t": <iso>, "i": <uuid>}`, opaque, recoverable from 0003's
    implementation in git history. `ERR_INVALID_CURSOR` is added.
  - `?sort=`, `?page[number]=` and any other unknown parameter stay 400s — the query schemas remain
    strict, per the rule `query.ts` already states.
  - `apps/web`: `useHotels`/`useUsers` become `useInfiniteQuery` following `links.next`; both
    `HotelsSection` and `UsersSection` render a sentinel that loads the next page on intersection.
  - **Verify:** as Task 1, plus `pnpm --filter web run test:e2e`
  - **Acceptance:** `page[size]=2` answers two rows and a `links.next`; following it to the end
    yields every row exactly once, and the last page answers `links.next: null`; a row inserted
    between two fetches neither duplicates nor skips a row; a truncated cursor answers 400
    `ERR_INVALID_CURSOR`; both tables load further rows on scroll

### Phase 5: Filtering

- [ ] Task 5: a filter per column
  - `apps/api`: `filter[name]` on hotels; `filter[name]`, `filter[email]`, `filter[role]` on users.
    Text filters are case-insensitive contains; `filter[role]` is a comma-separated set of exact
    enum values. An unknown `filter[…]` key is a 400.
  - The cursor gains `"f"`, the canonical form of the filters it was minted under; replaying it
    under different filters answers 400 `ERR_CURSOR_STALE` rather than seeking into a different
    result set. `ERR_CURSOR_STALE` is added.
  - `apps/web`: a filter input per column in both tables, debounced, resetting pagination on change.
    The role column matches the typed text against the **localized labels** from 0008 and sends the
    resolved enum values — so "aD" filters to admins in any locale, and the server never
    substring-matches a token the user cannot see.
  - **Verify:** as Task 4
  - **Acceptance:** `filter[name]=AD` matches "Adam" and "vlad"; `filter[role]=admin,user` answers
    every account and `filter[role]=nonsense` is a 400; a cursor from one filter replayed under
    another answers 400 `ERR_CURSOR_STALE`; typing "aD" into the role filter shows only admins;
    filtering then scrolling pages correctly through the filtered set

### Phase 6: Documentation

- [ ] Task 6: the record catches up
  - `apps/api/CLAUDE.md`: the response-shape rules, the error contract, the query conventions.
  - `apps/web/CLAUDE.md`: "When calling the API" — the boundary converts, components hold flat types.
  - `docs/specs/0020-json-api.md`: `**Status:**` corrected on landing.
  - `docs/specs/0003`, `0017`, `0018`, `0019`: `**Status:**` lines corrected to name 0020. Their
    current text claims to be awaiting a merge that already happened.
  - This plan moves to `docs/plans/0020-json-api.md`.
  - **Verify:** `pnpm format:check`; every path and symbol named in a changed doc still exists
  - **Acceptance:** no spec this work touches claims a status contradicted by git; the OpenAPI
    document at `/docs` renders the document schemas by `$id` and states that the API serves
    `application/json`, not the JSON:API media type

## Risks

- **`apps/web/tests/msw/handlers.ts` is the single point every response-shape task touches.** It
  mocks the API for every component suite, so a stale handler there fails suites far from the
  change. Update it in the same commit as the shape, never after.
- **`apps/api/tests/routes/docs/docs.test.ts` asserts the generated OpenAPI document.** It will fail
  in Tasks 1–5 by design; each task updates it rather than deferring to Task 6.
- **`GET /v1/hotels/me`.** Its resource `id` is the real uuid and its `links.self` the canonical
  URL, not `/me`. Easy to get wrong in Task 2 and invisible until a client follows a link.
- **The e2e login flow** (`apps/web/e2e/login.spec.ts`) exercises `/v1/auth/*`, whose bodies do not
  change — but its error assertions do, in Task 1.

## Out of scope

Everything the spec lists, and in particular the JSON:API media type, which is its own spec and MUST
be written rather than remembered.
