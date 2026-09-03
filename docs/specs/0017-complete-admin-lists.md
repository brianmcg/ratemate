# Spec: Complete lists — remove pagination from the admin collections

**Status:** implemented; landed on `main` 2026-09-03. **Its central rule no longer holds**:
`0020-json-api.md` pages both collections with a cursor, so a consumer no longer receives a whole
collection. What survives is everything else — the owner reaching the table in the hotel's own
response, the `(created_at, id)` indexes, and the argument that a partially loaded list produces a
confident, wrong answer, which is now why a cursor refuses to be replayed under different filters.
**Superseded by:** `0020-json-api.md`, on completeness and pagination.
**Supersedes:** `0003-cursor-pagination.md` for `/v1/hotels` and `/v1/users` — reversed by 0020,
which revives that design.
**Withdraws:** `0016-admin-list-pagination.md`, implemented on a branch and never merged.
**Source:** design discussion, 2026-09-03.

## Objective

`GET /v1/hotels` and `GET /v1/users` answer with the whole collection. No `limit`, no `cursor`, no
`includeTotal`, no page envelope. Every screen and every form reading those collections can trust
that what it has is all of it.

## Why the reason expired

0003 replaced offset pagination with keyset cursors, and its argument was measured and correct. The
case it called decisive was correctness, not speed: an offset drifts under concurrent writes, so a
reader sees a row twice or never sees it at all. It was benchmarked on **200,000 bookings for one
hotel**, described as "an append-heavy table read by a pricing model".

Of the three collections 0003 covered:

| Collection in 0003               | Today                                      |
| -------------------------------- | ------------------------------------------ |
| `/v1/hotels/{hotelId\|me}/rooms` | rooms was dropped; not in the schema       |
| `bookings`                       | "when it arrives" — it never arrived       |
| `/v1/hotels`, `/v1/users`        | one hotel per owner, one account per hotel |

Nothing that motivated cursors is still here. What remains inherited the convention: two collections
that grow a row per customer, are not written concurrently at a rate that can drift a reader, and
are read by one administrator. The machinery outlived its justification, and nobody revisited it.

## What keeping it cost

Two defects, and they are the same mistake seen twice:

1. **The admin tables merged a second list to render a column.** The hotels table read the accounts
   list to turn `ownerId` into a name — a _reference_ resolved against a _browsing_ endpoint, so it
   silently stopped resolving once either list was capped.
2. **The owner picker cannot be correct over a paginated collection.** A control offering a set of
   choices is wrong unless it offers all of them. With a page, the account you need may simply not
   be there and the dialog cannot say so. This is not fixable by paging harder: once search can no
   longer narrow a set, no bounded response can present it completely.

Both come from using a browsing primitive for **reference and selection**, which need completeness.
Pagination did not create either defect, but it is what made them unfixable in place.

## What changes

**`apps/api`**

- `/v1/hotels` and `/v1/users` accept no query parameters. Their schemas stay strict, so `limit`,
  `cursor`, `offset` or `includeTotal` is a 400 rather than a parameter quietly ignored.
- Both answer `{ "items": [ ... ] }`, ordered by `(created_at, id)`. `total` goes: a complete list
  counts itself.
- The cursor machinery goes — `encodeCursor`/`decodeCursor`, `cursorPayloadSchema`,
  `CursorCollection`, `afterCursor`, `toPage`, `collectPage`, `mapPage`, and `ERR_INVALID_CURSOR`.
  Git keeps it; `bookings` is where it comes back.

**`packages/schemas`**

- `page.ts` goes. `listResponseSchema(item)` replaces it — still one declaration read by both apps,
  for the reason the envelope was moved there in the first place: a hand-copied response shape had
  already drifted from the one the API serialized.
- `HotelPage`/`AccountPage` become `HotelList`/`AccountList`.

**`apps/web`**

- `usePaginatedList`, `LoadMore`, their tests and their i18n keys go.
- Both admin sections render `items` directly. No control, no count, no partial-view states.

## What is kept, deliberately

- **The `(created_at, id)` indexes.** They are the ordering now rather than a seek. Dropping them is
  a migration that buys nothing.
- **`precision: 3` on the timestamp columns.** Migration 0008 rewrote both tables under an
  `ACCESS EXCLUSIVE` lock and was meant to run before they held data. The columns MUST NOT change.
  Only the recorded reason changes, since it currently reads as being about cursor truncation.
- **The owner embedded in the hotel response.** `hotelResponseSchema` carries
  `owner: { id, name, email, role }` and no `ownerId`; the write bodies still name an owner by id.
  This is 0016's one piece that was never about paging — it is what stops the table merging two
  lists to render a column — and it stands on its own.

## Decisions

- **No `limit` at all, not even a generous one.** A cap the caller cannot lift is a truncation with
  better manners. The property this spec buys is that a consumer may trust the list is complete, and
  a limit removes exactly that.
- **`{ "items": [ ... ] }`, not a bare array.** A field can be added later without breaking a client.
- **Ordering stays `(created_at, id)`.** Deterministic, already indexed, and unchanged from what
  clients see today.
- **The response shape is shared, not restated per app.** The one thing 0016 got unambiguously right
  was moving the list shape into `packages/schemas`; that survives, minus the envelope fields.

## What this accepts

A list response is now bounded by the size of the table and nothing else. That is the deliberate
trade, and the signal to revisit it is a measurement — a response counted in megabytes, or a table
the browser visibly struggles to render — not a row count guessed in advance.

If it is revisited, the answer is **search narrowing the set in SQL**, not a page. Paging is what put
the picker in a position it could not be correct from.

## Success criteria

1. `GET /v1/hotels` and `GET /v1/users` return every row, and answer 400 to `limit`, `cursor`,
   `offset` and `includeTotal` alike.
2. No cursor, page envelope, `hasMore`, `nextCursor` or "Load more" exists in either app.
3. Both admin tables render every row, with no control and no count.
4. The hotels table still shows the owner's name, and still reads it from the hotels response.
5. The owner picker offers every account the API holds, so a choice absent from it means the account
   does not exist rather than that it was not fetched.
6. `apps/api`'s suite no longer asserts cursor behaviour for these two collections, and nothing else
   in it changes.

## Out

- **Search.** Its own spec, and cheaper than it was — see below.
- **The picker offering only eligible accounts.** A separate correctness fix: it currently offers
  accounts that already own a hotel, which the API refuses with 409.
- **`bookings`.** Not built, and 0003 still governs it.

## Follow-on

**Searching hotels by name.** 0016 forbade filtering in the browser because narrowing a _partially
loaded_ list produces a confident, wrong answer — matches on unfetched pages simply do not appear.
A complete list has no such problem, so this may need no API change at all. That is the direct
dividend of this spec, and the access path the administrator actually wants.

**The owner picker's eligibility filter**, so it stops offering accounts that answer 409.

**`bookings`, when it arrives.** 0003's cursor design is what to return to, keyed
`(hotel_id, starts_at, id)` or whatever it is ordered by. Its drift argument applies there and only
there.
