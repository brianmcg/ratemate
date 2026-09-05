# Spec: An admin assigns a hotel's owner by searching every account that can take it

**Status:** implemented; landed on `main` 2026-09-05, merged from `feat/json-api` together with
`0020-json-api.md`. This spec and its plan were committed to that branch rather than to `main`, and
the implementation followed them there rather than onto a branch of its own — both against the
workspace rule that a spec and its plan land on `main` while only the implementation waits. So the
merge order this line used to promise, 0021 after 0020, was never available: `feat/owner-assignment`
names an earlier commit of the same line and carries nothing `feat/json-api` did not. What the old
line got right is why it happened — the work sits entirely on 0020's cursor paging, `filter[q]` and
document boundary.
**Amends:** `0020-json-api.md`. Its "Out of scope" deferred "making the owner dropdown on the hotel
form a filtered, infinite-scrolling combobox" and claimed it would consume `filter[q]` plus
`page[cursor]` "with no further API change". That claim does not hold: eligibility is a predicate
`/v1/users` does not have. One filter is added here, and 0020's own status line is corrected to say
so.
**Source:** design discussion, 2026-09-05, following review of `feat/json-api`.

## Objective

The hotel form's owner picker offers every account that can own this hotel, reached by typing or by
scrolling, and offers nothing that cannot.

## Why now

Two defects, both introduced by 0020 and both in the same control.

**The picker stops at one page.** `HotelsSection` calls `useUsers()` and flattens `data.pages`, but
never calls `fetchNextPage` for it and renders no control that would. `PAGE_SIZE_DEFAULT` is 25, so
the picker holds the newest 25 accounts and no more. With more than that, an older account cannot be
assigned a hotel at all, and editing a hotel owned by one shows the **raw uuid** in the trigger —
`ownerLabel` falls back to the id when the account is absent from the list. Before 0020 `/v1/users`
answered whole, so this is a regression rather than a gap.

**The test that covers it asserts against a response the API cannot send.**
`HotelsSection/index.test.tsx`'s "offers an owner well past what the old page size would have held"
mocks `/v1/users` returning 120 accounts in one page with `links.next: null`. `PAGE_SIZE_MAX` is
100 and the default is 25. The test passes, and its comment claims "a choice absent from it now
means the account does not exist, not that the list stopped short of it" — the opposite of what the
real server does. A fixture MUST page the way the API pages, or it measures nothing.

**And most of what it offers cannot be chosen.** `hotels.owner_id` is `NOT NULL UNIQUE`, so an
account that already owns a hotel can never own another. The picker lists them anyway; picking one
is a guaranteed 409 `ERR_HOTEL_ALREADY_OWNED`, which the form already has a message for. The flow
is pick, submit, get refused, guess again. Making that search faster would make a dead end quicker
to reach, not rarer.

## Why the relationship is edited from the hotel, not the account

Recorded because it was asked, and because the answer constrains everything below.

`hotels.owner_id` is `NOT NULL`, `UNIQUE`, and `ON DELETE CASCADE`. The relationship is one-to-one
but **asymmetric in participation**: every hotel MUST have an owner, an account MAY have a hotel,
and a hotel cannot outlive its owner. It is a dependent entity.

A hotel field on the account form would therefore have to express states the schema forbids:

- Clearing it has no valid end state. `owner_id` is `NOT NULL`, so a hotel cannot be left
  ownerless — the control could be changed but never emptied.
- Setting it steals. Assigning an account to a hotel strips that hotel from whoever holds it, so
  one edit silently changes a second account the form does not name.
- **Its eligible set is empty by construction.** "Which users may own this hotel" has an answer:
  accounts with no hotel. "Which hotels may this account own" is hotels with no owner, and by
  `NOT NULL` there are never any.

So a relationship is edited from the side whose participation is mandatory — where it is a property
of the entity rather than a fact about something else pointing at it. Here that is the hotel.

## The eligible set

An account MAY own this hotel when it owns no hotel. When editing, the hotel's current owner is
additionally eligible, since leaving the owner alone MUST be possible.

`/v1/users` gains one query parameter:

| Parameter              | Semantics                                            |
| ---------------------- | ---------------------------------------------------- |
| `filter[unassigned]`   | Boolean. `true` restricts to accounts owning no hotel |

- It ANDs with `filter[q]`, which is unchanged: one search over name, email and role.
- It is a predicate over the relationship, not over an attribute — the resource has no `unassigned`
  field. JSON:API leaves the `filter` family entirely to the server, so this is legal, and the
  OpenAPI document is where it is published.
- `filter[hasHotel]=false` was considered and rejected: it reads as an attribute the resource does
  not carry, and the collection has no use for the `true` half.
- Unset means unrestricted, so `/v1/users` answers exactly as it does today for the users table.
- The predicate is `NOT EXISTS (SELECT 1 FROM hotels WHERE hotels.owner_id = users.id)`, not a left
  join with a null test: the anti-join states the question directly and cannot multiply rows.

**`/v1/users` MUST NOT learn a hotel's identity.** A parameter naming the hotel being edited —
`filter[assignableTo]=<hotelId>` — would fold the current owner in server-side and make search
uniformly coherent. It is rejected: it makes the accounts collection take a hotel as an argument,
coupling two collections that are otherwise independent, to serve one screen. The client resolves
the current owner instead, below.

**This is the second filter `/v1/users` carries**, and the first time two can be combined. A cursor
carries the filters it was minted under, so `filter[q]=x` alone and `filter[q]=x&filter[unassigned]=true`
MUST mint cursors that refuse each other. That already holds — the canonical filter string is
injective as of `0020` — but it stops being theoretical here.

## The current owner

The form already holds the owner: the hotels table reads `?include=owner`, so `hotel.owner` is a
whole account object. The picker merges it into the options client-side rather than asking the
server for it.

- It MUST be matched against the typed term locally, so typing the current owner's name finds them
  rather than returning nothing. Showing it unconditionally would put it in the results for a term
  it does not match, which is the same lie in the other direction.
- The local rule MUST mirror `filter[q]`: case-insensitive contains over name, email or role. It
  decides whether **one already-held row** belongs in the results; it is not a second search
  implementation, and it MUST NOT grow into one.
- It is a place the client and server can drift, and MUST carry a comment saying so.
- On create there is no current owner and nothing is merged.

## The picker

A search-as-you-type combobox, replacing the `Select`.

- `components/ui/combobox.tsx` wraps `@base-ui/react`'s `Combobox`, following the existing wrappers
  in `components/ui/`. Filtering is the server's, so `filter` is passed `null` — base-ui filters the
  `items` array itself otherwise, which would filter an already-filtered page and hide rows.
- The typed term is debounced through the existing `useDebouncedValue` before it becomes a request,
  as both tables already do.
- **The option list pages.** When matches exceed a page it follows `links.next`, the same idiom the
  tables use. `page[size]` stays the default 25: the scroll is what makes every match reachable, so
  a larger first page would be a number tuned to a guess.
- Ordering is `created_at DESC`, unchanged, so the account created most recently — very likely the
  one being assigned — is first with nothing typed.
- When no account is eligible, the list says so: `admin.hotels.form.ownerEmpty`, "No accounts
  without a hotel — create one first." Not a blank popup. Creating an account from inside the hotel
  form is out of scope; the users screen is one click away.

## How an owner is displayed

**One presentation, wherever an owner appears.** `apps/api`'s rule that an included resource is the
whole resource and that "the shape of a resource MUST NOT differ by who is asking" has a UI
counterpart: an owner rendered as a name in the table and as `name (email)` in the picker is that
same drift a layer up.

A shared `OwnerIdentity` component renders the email as the primary line and `name · role` beneath
it. It is used by the picker's options and by the hotels table's Owner column.

- Email is primary because it is the only **unique** human-readable identifier an account has —
  `users_email_lower_unique` guarantees it, and nothing constrains `name`. Two accounts may share a
  name, and a picker keyed on one cannot tell them apart.
- The role is shown because `filter[q]` matches it. A search that returns a row for a reason the row
  does not display is 0020's own argument for withdrawing 0008, applied to the same column.
- `ownerLabel` in `lib/admin-format.ts` is replaced by it. Its uuid fallback goes with it: the
  current owner is always among the options now, so the case it existed for cannot arise.

## Eligibility is a filter, not a lock

Another admin may claim an account between this list loading and this form submitting, and the
insert would then answer 409. The `ERR_HOTEL_ALREADY_OWNED` path and its message MUST stay. This
spec makes the dead end rare; it does not make it impossible, and a form that assumed otherwise
would be wrong at exactly the moment two operators worked at once.

## Acceptance criteria

- `GET /v1/users?filter[unassigned]=true` answers only accounts owning no hotel. Every other
  account is absent, including one whose hotel was created in the same session.
- `filter[unassigned]=true&filter[q]=ada` answers accounts matching **both**. `filter[unassigned]`
  with no `q` answers every eligible account, paged.
- `filter[unassigned]=false` answers what an unfiltered read answers.
- A cursor minted under `filter[q]=x` and replayed under `filter[q]=x&filter[unassigned]=true`
  answers 400 `ERR_CURSOR_STALE`.
- An unknown filter is still a 400, and `filter[unassigned]=maybe` is a 400 rather than a coercion
  to `false`.
- The picker reaches an eligible account that is not on the first page, by typing part of its email
  and by scrolling, against a mock that pages the way `apps/api` pages.
- No fixture in `apps/web/tests` answers a collection larger than `PAGE_SIZE_MAX` in one page.
- Editing a hotel shows its current owner in the trigger by email, never a uuid, whatever page that
  account would fall on.
- Typing the current owner's name finds them; typing a term they do not match does not.
- An account that already owns a different hotel never appears as an option.
- With no eligible account, the create form's picker states why rather than opening empty.
- The hotels table's Owner column and the picker's options render the same three facts through one
  component.

## Out of scope

- **Editing the relationship from the account.** Argued above: its eligible set is empty by
  construction.
- **A read-only hotel line on the user form.** It would serve discoverability without the impossible
  states, and it is genuinely worth doing — but the users table's lack of a hotel column is a
  decision `0013`'s tests pin, so revisiting it belongs to its own spec rather than riding along.
- Owner editing on `/dashboard`. An owner has no hotel screen at all yet; that is a build, not a
  fix.
- Swapping owners between two hotels. `UNIQUE` makes it three writes and a spare account; no screen
  asks for it.
- Creating an account from inside the hotel form.
- Filtering hotels by their owner. Still a join `/v1/hotels` does not do.
