# Spec: Cursor pagination

**Status:** revived. `0017-complete-admin-lists.md` removed pagination from `/v1/hotels` and
`/v1/users`; `0020-json-api.md` brings it back for both, in JSON:API's spelling — `page[cursor]`
and `page[size]`, ordered newest first. The design below stands, and the measurements are why.
Two things changed with it: the ordering reversed to `(created_at DESC, id DESC)`, and the cursor
additionally carries the filters it was minted under. `?includeTotal` was dropped rather than
carried forward — see 0020's "Out of scope". Landed on `main` 2026-08-30; no plan was archived for
it.
**Supersedes:** the pagination decisions in `0001-auth-and-tenancy.md`, which specified
`limit`/`offset` and a `total` on every list. Everything else in 0001 and 0002 stands.

## Objective

One pagination style across every collection: a cursor that seeks, rather than an offset that
counts past rows.

## The defect this fixes

Offset pagination has two problems, and the second is the one that matters.

**It degrades with depth.** Measured on 200,000 bookings for one hotel:

```text
                     OFFSET      CURSOR
page 1                0.16 ms     0.05 ms
page 100              0.72 ms     0.05 ms
page 1000             8.30 ms     0.25 ms
page 3000            18.91 ms     0.12 ms
count(*) for total   21.83 ms     not issued
```

**It drifts under concurrent writes, which is a correctness bug.** A row inserted before the
reader's position between two requests shifts everything after it: the reader sees a row twice
or never sees it at all. On an append-heavy table read by a pricing model, that means silently
wrong inputs. A cursor holds a _value_, not a count, so insertions elsewhere cannot move it.

The `total` is a separate cost: a `COUNT` on every list request, whether or not anything
displays it.

## What changes

Every list endpoint moves from `{items, total}` to:

```json
{ "items": [ ... ], "nextCursor": "eyJ0IjoiMjAyNi0wOC0yOVQxMDowMiIsImkiOiI3YThlIn0", "hasMore": true }
```

- `nextCursor` is `null` on the last page. Pass it back as `?cursor=` for the next.
- `hasMore` is free: the query asks for `limit + 1` rows and reports whether the extra one
  arrived. It is what a UI usually wants, and it costs no second query.
- `total` appears **only** when the caller sends `?includeTotal=true`, so the `COUNT` is paid
  on the one screen that displays a count rather than on every request.

| Method | Path                             | Query                             |
| ------ | -------------------------------- | --------------------------------- |
| GET    | `/v1/hotels/{hotelId\|me}/rooms` | `limit`, `cursor`, `includeTotal` |
| GET    | `/v1/hotels`                     | `limit`, `cursor`, `includeTotal` |
| GET    | `/v1/users`                      | `limit`, `cursor`, `includeTotal` |

`offset` is removed. The query schemas stay `.strict()`, so sending it is a 400.

## The cursor

- Sort key is `(created_at, id)`. `created_at` alone can tie; `id` breaks it, which is what
  makes the ordering total and the seek correct.
- The seek is a row-value comparison, `(created_at, id) > ($t, $i)`, which Postgres can satisfy
  from a composite index in one descent. Verified to generate correctly through Drizzle.
- The cursor is **opaque**: base64url of `{"t": <iso>, "i": <uuid>}`. Clients MUST NOT parse or
  construct one. Encoding it rather than exposing two raw parameters is what leaves the sort
  key free to change later.
- A malformed cursor answers **400** with `ERR_INVALID_CURSOR`. It is client input and MUST NOT
  reach a query.
- A cursor whose row has since been deleted still works: the comparison is on values, not on a
  reference to a row.

## Indexes

Each collection needs an index matching its sort key, or the seek degrades to a scan and the
change is pointless:

| Table    | Index                        |
| -------- | ---------------------------- |
| `rooms`  | `(hotel_id, created_at, id)` |
| `hotels` | `(created_at, id)`           |
| `users`  | `(created_at, id)`           |

This is the part that is cheap now and expensive later: adding an index to a large table is a
migration you would rather run against empty ones.

`bookings`, when it arrives, MUST be created with `(hotel_id, starts_at, id)` or whichever key
it is ordered by.

## Consequences of the precision change

Timestamps move to `precision: 3` so a value read out through a JS `Date` and sent back as a
cursor round-trips exactly. Postgres' default of microseconds cannot survive that trip: the
cursor truncates downward and then compares as EARLIER than the row it came from, returning
that row again on the next page.

**Altering a timestamp's precision rewrites the table.** Postgres takes an `ACCESS EXCLUSIVE`
lock for the duration, so the migration is instant on empty tables and an outage on populated
ones. It MUST be applied before there is data. `bookings` MUST be created at `precision: 3`
from the start rather than altered later.

## What is preserved

- Scope is still a `WHERE` clause on every statement. The cursor is an additional predicate,
  never a replacement for the hotel filter.
- The strict query schemas, so an unexpected parameter is still a 400.
- One envelope shape across every collection. A second shape for "small" collections was
  considered and rejected: at thousands of hotels the operator's listings are not small either.

## What this trades away

- **No page jumping.** There is no "page 7 of 20", only next. Clients paginate forwards or
  filter. Backwards paging is not specified here; it would need a reversed comparison and a
  `prevCursor`, and nothing needs it yet.
- **No total by default.** Screens that show one must ask for it.
- **Changing a sort order invalidates outstanding cursors.** They decode to a position in the
  old ordering. This is why the cursor is opaque, so the format can carry a version later.

## Success criteria

1. All five gates pass, and every suite passes alone.
2. No list endpoint accepts `offset`; sending it is a 400.
3. Paging through a collection with a cursor returns every row exactly once, with no
   duplicates and no gaps, while rows are being inserted.
4. `hasMore` is `false` and `nextCursor` is `null` on the last page, and only there.
5. `total` is absent unless `includeTotal=true`, and correct when present.
6. A malformed cursor answers 400 with `ERR_INVALID_CURSOR`, and never reaches a query.
7. Every hotel-scoped list still returns only the caller's own rows.

## Implementation order

Small enough to need no separate plan document. Tests first at each step.

1. `src/utils/pagination.ts` — cursor encode and decode, the query schema, and `ERR_INVALID_CURSOR`.
2. A migration adding the three indexes.
3. `rooms`, then `hotels`, then `users`: service query, route schema, tests.
4. CLAUDE.md, and the Postman collection's query parameters.
