# Spec: The resource API speaks JSON:API

**Status:** implemented; landed on `main` 2026-09-05, merged from `feat/json-api`. That branch
carried `0021-owner-assignment.md`'s implementation as well, so the two specs landed in one merge
rather than two — see 0021's own status line for why. The media type is deliberately not part of
it — see "What is adopted, and the one deliberate deviation". Amended 2026-09-05: that deviation
is permanent and recorded as such, not a pending follow-up spec.
**Amended by** `0021-owner-assignment.md`, which takes up the owner combobox this spec deferred:
its claim below that the combobox needs "no further API change" was wrong, since eligibility is a
predicate `/v1/users` does not have. `0021` also fixes two defects this spec shipped — the owner
picker reading one page and never asking for more, and a fixture answering a collection larger than
`PAGE_SIZE_MAX` in a single page.
**Withdraws:** `0008-role-display-labels.md` — the users table and its role picker show the stored
value, so a search matches what the reader sees.
**Supersedes:** `0018-shared-error-contract.md` entirely — its error _vocabulary_ survives, its
envelope does not. `0017-complete-admin-lists.md`'s rule that a collection answers whole, which
this replaces with a cursor. `0003-cursor-pagination.md`, whose design this revives in JSON:API's
spelling.
**Amends:** `0019-hotel-owner-include.md` — `include=owner` survives, but the owner arrives in a
top-level `included` array rather than nested, and `ownerId` becomes resource linkage.
`0005-openapi-documentation.md`, whose generated document now describes JSON:API documents.
**Source:** design discussion, 2026-09-03. Reference: <https://jsonapi.org/format/> (v1.1).

## Objective

`/v1/hotels` and `/v1/users` speak JSON:API: resource objects with `type`, `id` and `attributes`;
relationships as linkage; compound documents for includes; `errors[]` for every failure; cursor
pagination through `page[cursor]` and `links.next`; per-attribute filtering through `filter[…]`.

`/v1/auth/*` and `/health` keep the shapes they have and adopt only `errors[]`.

## Why now

The API has nine resource routes and one consumer. Every argument for JSON:API — a shape a reader
already knows, one error format, one pagination idiom, includes that are declared rather than
invented per endpoint — costs the same to adopt today as it does to design ad hoc, and it stops
each new endpoint being a fresh negotiation about what an envelope looks like. The same migration
against thirty endpoints and three consumers is a project.

Three decisions this repo already made are re-litigated by it, and all three come out the same way
or better:

- 0003 measured cursor pagination against offset on 200,000 rows: at page 3000, 18.91 ms versus
  0.12 ms, with `count(*)` for a total costing 21.83 ms on its own. That reasoning is untouched.
  0017 removed the pagination but kept the `(created_at, id)` ordering and the `hotels_created_id`
  and `users_created_id` indexes, so the seek has everything it needs already.
- 0017 argued that a partially loaded list produces a confident, wrong answer. That argument is
  why the cursor here refuses to be replayed under different filters (below), rather than why
  collections must answer whole.
- 0019 made the owner opt-in. JSON:API spells the same thing `include=owner`, and additionally
  forbids the foreign key as an attribute — so `ownerId` moves rather than disappears.

## What is adopted, and the one deliberate deviation

Adopted in full: document structure, resource objects, relationships and resource linkage,
compound documents, `errors`, `links`, `meta`, the `filter` and `page` query families, and the
`409`/`403` rules for mismatched or client-generated identifiers.

**Not adopted, permanently: the media type.** JSON:API requires `application/vnd.api+json` on both
sides, with specific 415 and 406 rules keyed on media-type parameters. This API serves and accepts
JSON:API documents as `application/json`, and will keep doing so.

That makes the API **knowingly non-conformant**, and this spec says so rather than letting the
generated OpenAPI document imply otherwise.

This spec originally deferred the media type to a follow-up and wrote that it MUST land as one.
The grounds were that it is the one part of the specification with no coupling to anything else
here: a content-type parser, an `onSend` hook, a negotiation hook that parses `Accept` for
`ext`/`profile` parameters, one change to `openapi.ts`'s existing `transform`, a header in
`apps/web/src/lib/api.ts`, and the test sites that spell `'content-type': 'application/json'`.
None of it touches a response body, so none of it gets harder for waiting.

That established the work is **cheap**. It never established what the work is **for**. Re-examined
2026-09-05, it buys the running application nothing:

- **No security.** Requiring a media type that is not CORS-safelisted stops a cross-origin form
  post before it reaches a handler. That class is already closed twice: `utils/auth.ts` refuses a
  write without a double-submit CSRF token checked against the session, and `apps/api` registers no
  custom content-type parser, so Fastify's default already rejects a body that is not
  `application/json`. A third name for the same content type closes it a third time.
- **No refusals that can occur.** The 415 and 406 rules fire on unsupported media-type parameters,
  and on an `Accept` whose every JSON:API instance carries an `ext`/`profile` this API does not
  serve. Only a client that already speaks the media type can produce either, so they guard a
  negotiation that cannot happen.
- **Nothing for `apps/web`.** `lib/api.ts` classifies a failure by inspecting the body
  (`isErrorDocument`), because a proxy's HTML 502 must not throw out of `request()`. A response
  media type would let it classify rather than sniff. That is tidier and changes no outcome.
- **Nothing for version skew.** `apps/web` is a static build on Pages and `apps/api` runs on Cloud
  Run, so they do not deploy atomically and a loaded tab does run old JS against a new API. The
  media type does not close that window. `profile`-based versioning would, and that is a larger
  decision than this one, not a consequence of it.

Every benefit the media type carries accrues at an interoperability boundary: a generic JSON:API
client library, a third-party consumer, a published API. This API has one consumer, in this repo,
typed from the same `packages/schemas` the API validates against.

Note what this argument is **not**, because this repo bans that argument. "Nothing exercises that
path yet" is not a reason and is not the reason here. The point is not that the negotiation has not
happened yet — it is that the mechanism's entire function is agreement between parties built
independently of each other, and this design has one party. The distinction is visible in the same
spec: the document shape, adopted in full above, pays off for a single first-party client, because
a reader already knows the shape and every endpoint reuses one error format and one pagination
idiom. The media type has no such payoff to defer.

**What reopens this.** The deviation is reconsidered when a consumer exists that is not built from
`packages/schemas` — a third-party client, a published API, or a generic JSON:API library brought
into `apps/web`. The cost then is the cost listed above, unchanged, since none of it touches a
response body.

Because the deviation is permanent, nothing here needs to keep room for it. The earlier rule that
the hook setting the media type MUST be registered per route plugin rather than on the root
instance is **withdrawn**: there is no such hook, and no route plugin owes its structure to one.
The boundary that rule protected is still real and still stated — `/v1/auth/*` and `/health` do not
answer JSON:API documents — but it is recorded in this spec and in the generated OpenAPI
description, not carried by a content type.

## The document shape

A hotel, with no include:

```json
{
  "data": {
    "type": "hotels",
    "id": "6f1c…",
    "attributes": { "name": "The Grand", "createdAt": "…", "updatedAt": "…" },
    "relationships": {
      "owner": {
        "data": { "type": "users", "id": "9ab2…" },
        "links": { "related": "/v1/users/9ab2…" }
      }
    },
    "links": { "self": "/v1/hotels/6f1c…" }
  }
}
```

`ownerId` is gone from `attributes` — JSON:API says a resource object's attributes SHOULD NOT
contain foreign keys, and `relationships.owner.data` is where the id belongs. 0019's argument for
keeping the id available to a caller that does not want the whole account is fully served: the
linkage is always present, and costs no join.

With `?include=owner`, the same `data` plus:

```json
{ "included": [ { "type": "users", "id": "9ab2…", "attributes": { … } } ] }
```

`included` is a flat array of unique resource objects, deduplicated by `(type, id)` — so a list of
forty hotels owned by three accounts carries three users, not forty.

A user resource carries `email`, `name`, `role`, `createdAt`, `updatedAt`. `password` is
**write-only**: it appears in a request document's `attributes` and never in a response. The
password hash appears in neither, as now.

`GET /v1/hotels/me` keeps working. `me` addresses the resource; it is not its identity, so the
returned object carries the real uuid as `id` and `links.self` names the canonical uuid URL.

### Request documents

`POST` and `PATCH` bodies are documents too:

```json
{
  "data": {
    "type": "hotels",
    "attributes": { "name": "The Grand" },
    "relationships": { "owner": { "data": { "type": "users", "id": "9ab2…" } } }
  }
}
```

The rules this brings, all from the specification:

- A `POST` whose `data.type` is not the collection's type answers **409**.
- A `PATCH` whose `data.type` or `data.id` disagrees with the URL answers **409**.
- A `POST` carrying a client-generated `data.id` answers **403**. The server assigns ids.
- A successful `POST` answers **201** with a `Location` header naming the created resource.
- A `PATCH` omitting a relationship leaves it untouched; one that includes it replaces it.

Existing authorization is unchanged and simply re-expressed: `relationships.owner` on
`POST /v1/hotels` is required for a caller with `MANAGE_ANY_HOTEL` and forbidden for one without,
and on `PATCH` it is readable only by the former. `userUpdateBodySchema`'s `minProperties: 1` rule
becomes: a `PATCH` document MUST carry at least one attribute or relationship.

## Errors

Every failure — on JSON:API routes and on `/v1/auth/*` and `/health` alike — answers:

```json
{
  "errors": [
    {
      "id": "<requestId>",
      "status": "403",
      "code": "ERR_PERMISSION_REQUIRED",
      "title": "Permission required",
      "detail": "…",
      "source": { "pointer": "/data/attributes/name" }
    }
  ]
}
```

- `id` is the request id. The specification defines it as "a unique identifier for this particular
  occurrence of the problem", which is what `requestId` already is. It does not need a `meta`.
- `status` is a string, per the specification.
- `code` is `ERROR_CODES` from `packages/schemas`, unchanged. 0018's whole point — one vocabulary,
  branched on by name, never on prose — is the part worth keeping, and it survives intact.
- `title` is the stable summary that does not change between occurrences, so it is the HTTP status
  phrase — today's `error` field, renamed. `detail` is the per-occurrence message, today's
  `message`. A per-code title was considered and rejected: `code` already carries the specific
  identity and `detail` the specific prose, and `@fastify/error` keeps a declared message template
  in a closure rather than on the instance, so a third vocabulary would have to be a second
  registry, free to drift from both.
- `source.pointer` is a JSON Pointer into the request document, so a body validation failure points
  at `/data/attributes/name`. Ajv's `instancePath` maps to it directly once bodies are documents.
  `source.parameter` names a rejected query parameter.
- **A `source` MUST NOT name a key the caller invented.** A missing property is named, because the
  schema's own `required` list is what names it. A rejected extra key is not, because that text is
  the caller's: `apps/api/CLAUDE.md`'s rule that an error names the rule and never the key would
  otherwise be lost the moment a pointer carried `additionalProperty`. An unknown key locates
  nothing.

**One error object per response.** The specification permits stopping at the first problem, and ajv
is configured to do exactly that (`allErrors` is unset, hence false). Turning it on to report every
validation failure at once is a real improvement and a separate decision; it MUST NOT ride along in
a spec that is already changing every response shape.

Five codes are added to the registry: `ERR_INVALID_CURSOR`, `ERR_CURSOR_STALE`,
`ERR_RESOURCE_TYPE_MISMATCH`, `ERR_RESOURCE_ID_MISMATCH`, `ERR_CLIENT_ID_UNSUPPORTED`.

## Pagination

`GET /v1/hotels` and `GET /v1/users` take `page[cursor]` and `page[size]`, and answer:

```json
{ "data": [ … ],
  "links": { "self": "/v1/users?page[size]=25", "next": "/v1/users?page[cursor]=eyJ0…" } }
```

- Ordering is `(created_at DESC, id DESC)` — newest first, which is what an admin list scrolling
  downward wants. The existing composite indexes serve a descending scan unchanged. This reverses
  0017's "oldest first", stated in `listResponseSchema`'s own description.
- The seek is the row-value comparison `(created_at, id) < ($t, $i)`, per 0003.
- `page[size]` defaults to 25 and is capped at 100. A larger value is a 400, not a silent clamp.
- `links.next` is a full URL the client follows rather than a query it assembles. It is `null` on
  the last page. Whether more rows exist is free: the query asks for `size + 1` and reports whether
  the extra row arrived.
- **No total.** A collection reports no row count, and there is no parameter to ask for one — see
  "Out of scope".
- The cursor is opaque: base64url of `{"t": <iso>, "i": <uuid>, "f": <canonical filters>}`. Clients
  MUST NOT parse or construct one. A malformed cursor answers 400 `ERR_INVALID_CURSOR`.
- **A cursor carries the filters it was minted under.** Replaying one against different filters
  answers 400 `ERR_CURSOR_STALE` rather than seeking validly into a different result set — which
  would produce exactly the confidently wrong list 0017 objected to. The client restarts pagination
  when a filter changes.

Timestamps are already `precision: 3` (`db/schema/columns.ts`), so a value round-trips through a JS
`Date` and back into a cursor exactly. 0003 made that change; nothing further is needed.

## Filtering

The two collections ask differently, because their screens do.

| Collection   | Parameter      | Semantics                                                  |
| ------------ | -------------- | ---------------------------------------------------------- |
| `/v1/hotels` | `filter[name]` | case-insensitive contains, on one column                   |
| `/v1/users`  | `filter[q]`    | case-insensitive contains on **name, email or role**, ORed |

JSON:API reserves the `filter` family and defines nothing inside it, so this grammar is ours and
the OpenAPI document is where it is published. An unknown `filter[…]` key is a 400, matching the
strictness the query schemas already have — including `filter[name]` on `/v1/users`, which this
collection does not offer.

**`/v1/users` takes one search, not one filter per column.** Its screen offers a single box above
the table, and a row it should find may match on any column — so the three predicates are ORed,
where an ordinary pair of filters would be ANDed. `q` carries the term and nothing else: the server
owns which columns are searched, because it is the only side that knows the schema and the indexes,
and a client naming them would be an arbitrary field list to validate for no gain.

`/v1/hotels` keeps a per-column filter, because its screen still has one, under the name column.

**The role is searched as the value it is stored as, and the table now shows that value.** An
earlier draft of this spec had the client resolve the typed text against the localized labels from
`0008-role-display-labels.md` and send exact enum values, because matching `admin` on the server
would have matched a token the reader never sees — right in English by coincidence, wrong in the
next locale. Showing the stored value instead removes the mismatch rather than working around it:
what the reader sees is what is matched, so a search that hits a role is explicable from the row it
returned. That withdraws 0008 — see its own status line for what it cost.

A search over a two-value role column is eager either way: "s" matches every `user` row, because
`user` contains an "s". Showing the stored value is what makes that legible rather than mysterious.

A contains-filter cannot use the `(created_at, id)` index for its predicate, so Postgres scans in
keyset order and discards non-matches. Always correct, and slower as the tables grow. The fix, if it
ever matters, is a `pg_trgm` GIN index, which cannot be combined with the keyset ordering — a real,
separable, later decision this spec does not pre-empt.

## No sorting

`sort` is not supported, and `?sort=` is a **400** — not ignored. `query.ts` already states the rule:
dropping a schema does not make a route strict, it makes it unchecked.

This is a deliberate trade, and it is what keeps the rest cheap. A keyset cursor must encode
whatever the list is ordered by plus a unique tiebreaker, so every sortable column costs its own
composite index per table, and a cursor minted under one sort key and replayed under another is
meaningless — a second class of stale cursor to detect and reject. Fixing the order at
`(created_at, id)` means one codec, one predicate, zero migrations, and the indexes already exist.

Column reordering in the admin tables is what is given up. With a filter on every column, finding a
row is a filtering job.

## Endpoints

| Method | Path                       | Query                                                   |
| ------ | -------------------------- | ------------------------------------------------------- |
| GET    | `/v1/hotels`               | `include`, `page[cursor]`, `page[size]`, `filter[name]` |
| POST   | `/v1/hotels`               | none                                                    |
| GET    | `/v1/hotels/{hotelId\|me}` | `include`                                               |
| PATCH  | `/v1/hotels/{hotelId\|me}` | none                                                    |
| DELETE | `/v1/hotels/{hotelId\|me}` | none                                                    |
| GET    | `/v1/users`                | `page[cursor]`, `page[size]`, `filter[q]`               |
| POST   | `/v1/users`                | none                                                    |
| GET    | `/v1/users/{id}`           | none                                                    |
| PATCH  | `/v1/users/{id}`           | none                                                    |
| DELETE | `/v1/users/{id}`           | none                                                    |

Every route not listing a parameter keeps `noQueryParametersSchema`, so sending one is a 400.

## What changes

**`packages/schemas`**

- Document schemas: a resource object generic, a relationship object, `included`, `links`, `meta`,
  and the `errors` document. Each shared piece gets a `$id` so `addSchema` and `Type.Ref` resolve
  it and the OpenAPI document names it rather than inlining copies.
- `listResponseSchema`, `List` and `ListOf` are deleted. `errorResponseSchema` is replaced.
- The flat types (`Hotel`, `Account`, `HotelWithOwner`) **stay**. They are what `apps/web`'s
  components name; the document schemas are what the wire carries. Both live here so neither side
  restates the other.
- `hotelBodySchema`/`userCreateBodySchema`/`userUpdateBodySchema` become the `data` of a request
  document. Their field-level rules — the non-blank `pattern`, the password length, `minProperties`
  — are unchanged and simply move down a level.

**`apps/api`**

- A serializer per module, beside the mapper it replaces: `toHotelResource`, `toAccountResource`,
  and one shared function that assembles a document from resources plus a deduplicated `included`.
  This keeps `apps/api/CLAUDE.md`'s rule that a response shape and the mapper producing it live
  together in the module's `*.schema.ts`.
- Hand-written rather than a serializer library: the documents must be TypeBox schemas anyway, for
  Fastify's validation and for the OpenAPI output 0005 publishes. A library that built documents
  outside the schema would leave the published document describing something other than what ships.
- `errorHandler` and `notFoundHandler` emit `errors[]`. Fastify's own codes (`FST_ERR_VALIDATION`)
  and the rate limiter's 429 keep flowing through unchanged, as 0018 established.
- Cursor encode/decode and the seek predicate, per 0003 — recoverable from git history rather than
  designed again.
- Filter predicates, and the strict query schemas that reject anything else.

**`apps/web`**

- `lib/api.ts` gains `deserialize()` and `serialize()` at the boundary. `deserialize` flattens
  `{type, id, attributes, relationships}` into the existing flat types and resolves `included` by
  `(type, id)` back into `owner`, so components keep receiving a `Hotel` with an `owner`. This is
  the same move the file already makes for errors, and what every mainstream JSON:API client exists
  to do — no component should read `data.attributes.name`.
- `ApiError` reads `errors[0]`: `code` from `code`, `message` from `detail`, `requestId` from `id`.
  It keeps the whole array for the case where a later `allErrors` change starts sending several.
- `useHotels`/`useUsers` become `useInfiniteQuery`, following `links.next`.
- Both admin tables get infinite scrolling in place of the current whole-collection render. The
  hotels table gets a filter box under its name column; the users table gets one search box above
  it, over every column, and shows the stored role rather than a translated label.

**Documentation**

- `apps/api/CLAUDE.md` and `apps/web/CLAUDE.md`: the response-shape and calling conventions.
- The `**Status:**` lines of 0003, 0017, 0018 and 0019 are corrected to name this spec. Six specs on
  `main` currently claim to be awaiting a merge that already happened; the four this one touches are
  fixed here, and the rest are not this spec's business.

## Acceptance criteria

- `GET /v1/hotels` answers `{ data: [ … ], links: { self, next } }`, every element carrying `type`,
  `id`, `attributes` and a `relationships.owner` with linkage. No element carries `ownerId` as an
  attribute.
- `GET /v1/hotels?include=owner` carries the same `data` plus an `included` array holding each
  distinct owner exactly once, whose attributes are byte-identical to that account's
  `GET /v1/users/{id}` `data.attributes`.
- `GET /v1/users?page[size]=2` answers two rows and a `links.next`; following it yields the next two
  with no row seen twice and none skipped, and the final page answers `links.next: null`.
- Inserting a row between two page fetches does not duplicate or skip a row in the sequence.
- `GET /v1/users?filter[q]=AD` matches "Adam", "vlad" and every admin — one term, three columns.
- `GET /v1/users?filter[name]=AD` answers 400: this collection offers one search, not per-column
  filters.
- A cursor from one search replayed under another answers 400 `ERR_CURSOR_STALE`. A truncated cursor
  answers 400 `ERR_INVALID_CURSOR`.
- `?sort=name`, `?page[number]=2`, and an unknown `filter[nope]` each answer 400.
- `POST /v1/hotels` with `data.type: "users"` answers 409; with a client-supplied `data.id` answers
  403; on success answers 201 with a `Location` header.
- `PATCH /v1/hotels/{id}` whose `data.id` names a different hotel answers 409.
- Every failure across the API — including `/v1/auth/login` and `/health` — answers `errors[]` with
  `id` equal to the request id and `code` from `ERROR_CODES`.
- `/v1/auth/*` success bodies are unchanged from today.
- No response carries a password or a password hash.
- The users table searches every column from one box and the hotels table filters its name column;
  both scroll, and the hotels table still renders the owner's name
  from the hotel's own request, never by merging `/v1/users`.
- The generated OpenAPI document states that the API serves `application/json` rather than the
  JSON:API media type, and which routes answer documents. It names one registered schema,
  `ErrorDocument`; the resource documents are inlined, as `hotelResponseSchema` and `accountSchema`
  already were. Registering those under their own `$id` would make the document more readable and is
  worth doing — but it is a change to how schemas are registered, not to what is on the wire, and
  `tests/app.test.ts` pins the registered list, so it belongs to its own decision rather than
  riding along here.

## Out of scope

- **The media type.** A permanent deviation, not a pending spec — argued above, together with the
  one condition that would reopen it.
- Relationship endpoints (`/v1/hotels/{id}/relationships/owner`). Nothing needs one; the linkage and
  `links.related` are enough.
- Sparse fieldsets (`fields[hotels]`). Legal to omit — the specification makes support a MAY — and
  both resources are small. An unknown `fields[…]` is a 400 until then.
- `allErrors`, and multi-error responses. Worth doing; not here.
- **A total row count.** A cursor knows where it is, not how far the list runs, so a total means a
  separate `COUNT` — 21.83 ms on 0003's 200,000-row measurement, more than the page fetch it
  accompanies. 0003 made it opt-in through `?includeTotal=true`; this spec drops the parameter
  outright, because no screen it specifies displays a count. Infinite scroll shows rows, not
  "25 of 340". Re-adding it is one `meta` field and one query.
- Backwards paging and `links.prev`. Infinite scroll goes one way.
- Extensions and profiles.
- Making the owner dropdown on the hotel form a filtered, infinite-scrolling combobox. Deliberately
  deferred — but it is the reason 0017's whole-collection rule had to go, and this spec's
  `filter[q]` plus `page[cursor]` on `/v1/users` is exactly what it will consume, with no further
  API change.
