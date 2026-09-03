# Spec: Admin lists stop truncating — follow the cursor, share the page envelope

**Status:** withdrawn, superseded by `0017-complete-admin-lists.md`. It was implemented on
`feat/admin-list-pagination` and never merged: making the client honour the cursor exposed that a
paginated collection cannot serve the picker and the name lookup that read it, and 0017 removed the
pagination instead. The one part that was never about paging — the owner embedded in the hotel
response — was carried into 0017 and kept. Everything below is the reasoning as it stood.
**Source:** confirmed intent via `interview-me`, 2026-09-03.

## Objective

`/admin/hotels` and `/admin/users` are the generic surface for an administrator to perform any CRUD
operation on any hotel or account. That is the requirement, and it carries an invariant: **no row is
unreachable because of where it falls in the list.**

The screens break it. They request `?limit=100` — the API's maximum — ignore `nextCursor` and
`hasMore` entirely, and ask for `includeTotal=true` only to discard the count. Row 101 does not
exist as far as the administrator is concerned: no error, no notice, no control to see further. The
screen looks complete while being wrong, which is worse than looking incomplete.

Two defects and one contract gap:

1. **Silent truncation.** Rows past the first page are unreachable and unmentioned.
2. **A count paid for and discarded.** `includeTotal=true` costs the API a `COUNT` that nothing
   renders.
3. **The page envelope is declared twice** — `pageResponseSchema` in
   `apps/api/src/utils/pagination.ts`, `Page<T>` in `apps/web/src/lib/admin-api.ts`. Rename a field
   in one and the other compiles and reads `undefined`: the same silent class as the defects above.

## Sizing

These screens are expected to hold **hundreds of rows now and thousands within a couple of years**.
That is a constraint on the design, not a description of the current database:

- loading every page eagerly is out — it does not survive the upper end;
- at the upper end, reaching a row by paging alone stops being usable, so **finding by name is a
  real requirement**, deliberately deferred to its own spec (below). What ships here MUST NOT need
  replacing when it lands.

## Scope

**In:** following the cursor until the administrator chooses to stop; a "Load more" control; a count
that states what is loaded against the true total; keeping loaded rows when a later page fails; one
reusable fetching primitive shared by both lists; moving the page envelope and the pagination query
schema into `packages/schemas`.

**Out:** search and filtering — the next spec, and the reason several decisions below exist; sorting;
virtualisation; offset pagination; backward cursors; any change to how the two endpoints query,
authorize or paginate; the error envelope and `ERR_*` union.

**Never:** filter or search by narrowing rows already loaded in the browser. With incremental
loading that produces a confident, wrong answer — matches in unloaded pages simply do not appear,
which is the defect this spec exists to remove, wearing a different hat. Filtering MUST be a query
parameter the API applies in SQL across the whole set, with the cursor composed on top of it.

## Decisions

- **"Load more", not infinite scroll and not eager loading of every page.** Bounded, explicit, and
  it fits forward-only keyset cursors. Eager loading does not survive thousands of rows.
- **Page size 50** — the API's own default. The client stops naming the maximum and stops holding an
  opinion the server already holds.
- **"Showing 50 of 127" while more remain; "127 hotels" once complete.** Truncation is never silent,
  and a complete list is never made to look partial.
- **`includeTotal=true` on the first request of a list only.** Each one costs a `COUNT`, and the
  loaded half of that sentence comes from rows already in hand.
- **A failed later page keeps the rows already loaded**, with an inline error and a retry beside the
  control. Failing to fetch _more_ MUST NOT discard what the administrator is reading.
- **One primitive, not two copies.** The two lists differ only in path and row shape.
- **The "Load more" control lives in `components/common/`.** `HotelsSection` and `UsersSection`
  share no component parent — mutually exclusive routes — which is the same reasoning `0015` applied
  to `ConfirmDeleteDialog`.
- **No `loadAll()` on the primitive.** Speculative until something needs it.

## Contract changes

`packages/schemas` gains the envelope both sides read:

- `pageResponseSchema(item)` — the factory `apps/api`'s list routes build their responses with.
- `Page<T extends TSchema>` — `Static<ReturnType<typeof pageResponseSchema<T>>>`. The type derives
  in full from the factory: neither the envelope fields nor `items` is written a second time, so
  renaming one in the schema moves the type with it. A hand-written envelope — even of only the one
  field the generic appears to force — MUST NOT be reintroduced.
- `AccountPage` and `HotelPage` — the envelope paired with each item, so a consumer names the shape
  it receives rather than the schema the API validates with. Schemas are how the server implements
  the contract; a type is the face that contract presents to whoever reads it.
- `paginationQuerySchema` and the `limit` bounds, so the client builds its query from the same
  declaration the API validates it against rather than from a literal.

`apps/api/src/utils/pagination.ts` keeps the keyset and cursor machinery, which is server-only.
`apps/web/src/lib/admin-api.ts` deletes its `Page<T>` and imports the paired types, `type`-only: the
client never executes a schema, so no validation library belongs in its bundle.

## The primitive

A hook in `apps/web`, per `0015`'s structure conventions, over TanStack Query's infinite-query
support:

- takes a path, a page size, and **arbitrary additional query parameters**;
- returns accumulated rows, the total when known, whether more remain, a loader for the next page,
  and the error state of the most recent page fetch;
- owns the cursor. Per `apps/api`'s rule the cursor is opaque: the client MUST send back what it was
  given and MUST NOT parse or construct one.

The parameter passthrough is what keeps the deferred filtering spec from forcing a redesign: a
filter becomes another parameter and paging composes on top unchanged. A filtered list is still a
`Page<T>` — filtering narrows which rows a page holds, never the envelope's shape.

## Success criteria

1. With more rows than one page, both lists render the first 50 with a "Load more" control and read
   `Showing 50 of N`.
2. Loading every page reaches the full set; the control and the "of N" wording both disappear at
   completion, leaving the plain total.
3. `hasMore` — not a comparison of counts — decides whether the control renders, so a total that
   disagrees with the rows in hand cannot strand the administrator.
4. A failed second page leaves the first page's rows on screen with an error and a retry that
   refetches only the failed page.
5. Only the first request of a list carries `includeTotal=true`.
6. The envelope's fields are declared exactly once across the workspace.
7. No client-side row filtering exists.
8. `apps/api`'s pagination tests pass untouched: this spec changes no endpoint behaviour.

## Testing strategy

- **`apps/web`** — Vitest with MSW serving a multi-page fixture: the first page renders with its
  count; "Load more" appends rather than replaces; the control disappears when `hasMore` is false; a
  second-page failure keeps the first page's rows and offers a retry; the retry appends. Each of
  these fails against the screens as they stand.
- **`apps/api`** — no new endpoint tests; the keyset suite covers the server. One test asserts the
  routes build their responses from the shared envelope, so a local redeclaration fails.
- **Manual** — seed past one page and confirm the last row is reachable.

## Open questions

None. The three the first draft carried were resolved before this revision: the control's home
follows `0015`'s existing rule, `loadAll()` is speculative and omitted, and both sections already
distinguish "loading" from "empty" (`isPending` against `items.length === 0`), so neither needs
adding here.

## Follow-on

Finding a hotel or account by name. Required at the sizing above, out of scope here, and the reason
this spec insists on a parameter-passing primitive and forbids client-side filtering.
