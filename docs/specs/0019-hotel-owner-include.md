# Spec: The hotel owner is an opt-in include, and is the whole account

**Status:** implemented; landed on `main` 2026-09-03. **Amended by** `0020-json-api.md`:
`?include=owner` survives with the same meaning and still governs the join, but the account now
arrives in the document's top-level `included` rather than nested inside the hotel, and `ownerId`
moves from an attribute to `relationships.owner.data` — JSON:API says a resource object's
attributes SHOULD NOT carry a foreign key. The argument for keeping the id available without a
join is unchanged; only where it sits is.
**Amends:** `0017-complete-admin-lists.md`, Task 1, which made the owner an unconditional embed.
Its completeness rule for `/v1/hotels` and `/v1/users` stands unchanged.
**Source:** design discussion, 2026-09-03.

## Objective

A hotel response carries `ownerId` always and a full `owner` object only when the caller sends
`?include=owner`. The embedded owner is the same `accountSchema` `/v1/users` answers with — the
whole account, not four picked fields.

## Why

0017 Task 1 embedded the owner to fix a real defect: the admin table resolved `ownerId` against
`/v1/users`, so the column stopped resolving once either list was capped. Embedding the owner fixed
it. Making the embed unconditional was the part that overshot.

Two costs follow from it.

1. **Every reader pays for the join.** `GET /v1/hotels` inner-joins `users` for every row whether or
   not the caller renders an owner. Today one screen does. A hotel-scoped read that only needs the
   hotel's own columns has no way to say so.
2. **The embed is a subset, so it is a third shape.** `Type.Pick(accountSchema, ['id', 'name',
'email', 'role'])` is neither the account nor the hotel. A consumer holding a hotel's owner
   cannot pass it anywhere an `Account` is expected, and `createdAt`/`updatedAt` are missing for no
   stated reason.

`include` fixes both. The caller states what it needs; the server does exactly that work.

## Why `ownerId` returns

0017 Task 1 removed `ownerId` from the response, and `hotels.test.ts` asserts a hotel `MUST NOT
carry a bare ownerId`. That assertion made sense while the owner was always embedded — a bare id
alongside a whole object is a second way to say the same thing.

It stops making sense once the embed is optional. Without `ownerId`, the default response names no
owner at all, and a caller wanting only the id MUST fetch the whole account to get it. `ownerId` is
the hotel's own column; it is not a reference the caller has to resolve elsewhere unless it wants
the account.

## What changes

**`packages/schemas`**

- `hotelResponseSchema` gains `ownerId` (uuid, required) and its `owner` becomes
  `Type.Optional(accountSchema)` — the whole account, replacing the `Type.Pick`.
- `hotelQuerySchema` is added: `{ include?: 'owner' }`, `additionalProperties: false`.
  `include` is `Type.Enum(HOTEL_INCLUDES)` over a one-value list. `owner` is the only include there
  is, so the schema says so; `?include=anything-else` is a 400.
- `HotelWithOwner` is added — `Hotel` with `owner` required. A caller that sends `?include=owner`
  names this, rather than handling an absence its own request ruled out.

**`apps/api`**

- `GET /v1/hotels` and `GET /v1/hotels/{hotelId|me}` declare `querystring: hotelQuerySchema`.
- `POST /v1/hotels`, `PATCH` and `DELETE /v1/hotels/{hotelId|me}` declare
  `querystring: noQueryParametersSchema`. They do not take `include`, so `?include=owner` there MUST
  be a 400 rather than a parameter silently ignored. They currently declare no query schema at all,
  which means unchecked, not strict.
- `hotels.service.ts` joins `users` **only** when the owner was asked for. The include governs the
  query, not just the response: hiding a row the server already fetched would leave `include` a
  claim the code does not make.
- `HotelSummary.owner` becomes `AccountSummary` from `users.schema.ts`, optional.
  `toHotelResponse` delegates to `toAccountResponse` for it, so one mapper produces the account
  shape wherever it appears.
- `scope.ts`'s cached `request.resolvedHotel` carries no owner. It exists to confirm a hotel exists
  and is in scope, which needs no join. `GET` re-reads when the caller asked for an owner.

**`apps/web`**

- `useHotels()` requests `/hotels?include=owner` and is typed `HotelWithOwner`. The admin table
  renders the owner's name, so it MUST ask for one.
- `HotelsSection` holds `HotelWithOwner`, so the table renders `hotel.owner.name` with no optional
  chaining: the screen asks for the owner, so the type says it has one. `HotelFormDialog` keeps
  `Hotel` — it reads only `name` and `ownerId`, so it has no business demanding an embed.

**Documentation**

- `apps/api/CLAUDE.md`'s rule that a response MUST carry what a screen displays is corrected. The
  rule is right; `/v1/hotels` is no longer an example of an unconditional embed. It becomes: a
  screen MUST be able to get everything it renders in one request, and `include` is how it asks.

## Acceptance criteria

- `GET /v1/hotels` with no query answers rows of `{id, ownerId, name, createdAt, updatedAt}` and no
  `owner` key.
- `GET /v1/hotels?include=owner` answers the same rows plus `owner`, carrying `id`, `email`, `name`,
  `role`, `createdAt` and `updatedAt` — byte-identical to that account's `/v1/users/{id}` body.
- `GET /v1/hotels/me` and `GET /v1/hotels/{uuid}` behave the same way, for owner and operator alike.
- `?include=owner` on `POST`, `PATCH` or `DELETE` answers 400.
- `?include=nonsense` and `?include=owner,owner` answer 400 on the two read routes.
- No response ever carries a password hash.
- The admin hotels table still renders the owner's name from the hotel's own response, never by
  merging `/v1/users`.

## Out of scope

- A second includable resource. There is one, and `HOTEL_INCLUDES` is where a second is added.
- `include` on `/v1/users`. Nothing there embeds anything yet.
- Comma-separated or repeated `include`. Both remain open; `?include=owner` keeps working under
  either, so neither is foreclosed.
