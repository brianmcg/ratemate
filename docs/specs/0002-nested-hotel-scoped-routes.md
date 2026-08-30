# Spec: Nested hotel-scoped routes

**Status:** implemented; landed on `main` 2026-08-29. Its plan is archived under `docs/plans/`.
**Supersedes:** the routing decisions in `0001-auth-and-tenancy.md`, which listed nesting as
out of scope. That document stays as the record of what was built and why; this one records
the reversal. Everything in 0001 about sessions, passwords, CSRF and the data model stands.

## Objective

Serve the tenant and the operator from **one** nested route tree, so that adding a
hotel-scoped resource is a single registration.

## The defect this fixes

0001 gave the tenant a flat surface scoped from the session, and the operator a parallel
surface scoped from the path. That is secure and it works. Its flaw is procedural: every new
hotel-scoped resource must be registered **twice**, and omitting the second registration fails
**silently**. No error, no failing test — the operator simply lacks a capability nobody
notices until they reach for it.

The defect class is a per-resource manual step whose omission is invisible. One registration
removes the step rather than documenting it.

## What changes

`/v1/hotel` and `/v1/admin/*` are replaced by one tree. The hotel id segment accepts the
literal `me`, so a caller with exactly one hotel never has to name it — the server already
knows it, and asking the client to restate it invites sending the wrong one.

| Method           | Path                                  | Who                                  |
| ---------------- | ------------------------------------- | ------------------------------------ |
| POST             | `/v1/hotels`                          | Any caller whose `hotel_id` is null. |
| GET              | `/v1/hotels`                          | Admin only. Lists every hotel.       |
| GET PATCH DELETE | `/v1/hotels/{hotelId\|me}`            | The owner, or the admin.             |
| GET POST         | `/v1/hotels/{hotelId\|me}/rooms`      | The owner, or the admin.             |
| GET PATCH DELETE | `/v1/hotels/{hotelId\|me}/rooms/{id}` | The owner, or the admin.             |
| GET              | `/v1/users`                           | Admin only.                          |
| POST GET         | `/v1/auth/*`                          | Unchanged.                           |
| GET              | `/health/*`                           | Unchanged, anonymous.                |

`POST /v1/hotels` stays restricted to a caller with no hotel. The admin MUST NOT create one: it
would have no owner, a state nothing else in the model produces.

A tenant MAY use their own uuid instead of `me`. URLs stay shareable; `me` is a shortcut, not a
separate mode.

## Authorization

One resolver, on a hook over the `/v1/hotels/:hotelId` subtree. It is the single place that
decides which hotel a request may touch.

```ts
// Explicit allows, terminal deny. A role added later that forgets its case is
// refused rather than admitted.
const resolveScope = async (request): Promise<string> => {
  const { hotelId } = request.params;

  if (hotelId === 'me') {
    if (request.user.hotelId === null) throw httpError(403, 'This account has no hotel');
    return request.user.hotelId;
  }

  if (request.user.role === 'admin') {
    await requireHotelExists(request.db, hotelId);
    return hotelId;
  }

  if (request.user.hotelId === hotelId) return hotelId;

  throw httpError(404, 'Hotel not found');
};
```

- The hook is registered **once** on the subtree, so a resource added beneath it inherits
  authorization rather than remembering it.
- A foreign hotel answers **404, not 403**. Existence is not disclosed, matching the rule
  already applied to rooms.
- The param schema is `z.union([z.literal('me'), z.uuid()])`.

## What this trades away, stated plainly

Under 0001 a tenant route had **no hotel parameter at all**, so cross-tenant access was
structurally impossible. Here the parameter always exists and one authorization check stands
between it and another hotel's data.

That is a real reduction in guarantee, accepted for a reason: the check is inherited by an
entire subtree, so forgetting it requires mounting a resource outside that subtree — a
conspicuous mistake — whereas the step this replaces was forgettable on every single resource.
A design whose incomplete state is unreachable beats one whose incomplete state is merely safe.

## What is preserved, and MUST NOT regress

- Scope is a `WHERE` clause on every statement, including pagination counts. Never a check
  applied after a row is fetched.
- Another hotel's row answers 404.
- `requireCsrf` on every POST, PATCH and DELETE.
- The request body and query string still carry no hotel id. The id moves to the **path**,
  where it is authorized rather than trusted. `.strict()` schemas stay.
- Sessions, password handling, the admin seed, and the data model are untouched.

## Project structure

```text
src/routes/hotels/     RENAMED from routes/hotel/. The nested tree and its resolver.
src/routes/rooms/      UNCHANGED handlers. Mounted once, under the hotels subtree.
src/routes/users/      NEW. GET /v1/users, admin only.
src/routes/admin/      DELETED. Its two genuinely admin-only routes move above.
src/routes/scope.ts    CHANGED. One resolver; tenantScoped and scopeFromSession retire.
```

## Success criteria

1. All five gates pass, and every suite passes alone.
2. `grep -rn "routes/admin" src` returns nothing.
3. Adding a hotel-scoped resource requires exactly **one** registration, demonstrated by rooms
   being registered once.
4. A tenant reaching another hotel's rooms answers 404, by uuid and by any other means.
5. A tenant reaching `/v1/hotels/{someone-elses-id}` answers 404.
6. An account with no hotel using `me` answers 403; an admin using `me` answers 403.
7. No `WHERE` clause in a hotel-scoped query loses its hotel filter.

## Risks

| Risk                                                         | Mitigation                                                                                           |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| A single authorization point is now load-bearing for tenancy | It is ~12 lines in one file, deny-by-default, and covered by cross-tenant tests on every verb.       |
| Every route test's URLs change at once                       | Tests are updated in the same commit as the routes they cover; the suite is the regression guard.    |
| `me` is a magic string, so the segment is not always a uuid  | Validated by a union schema. Established convention: GitHub `/user`, Google and Spotify `/users/me`. |
| A resource mounted outside the guarded subtree               | Success criterion 3 plus a test asserting an unauthenticated call to every route answers 401.        |

## Open questions

None blocking. One noted for later: if a future role is neither owner nor admin — a
hotel-level read-only account, deferred in 0001 — it becomes a fourth branch in the resolver.
The terminal deny means it fails closed until that branch is written.
