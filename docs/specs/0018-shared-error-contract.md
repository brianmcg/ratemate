# Spec: The error contract moves to `packages/schemas`

**Status:** implemented; landed on `main` 2026-09-03. **Superseded by** `0020-json-api.md`: the
envelope described below is replaced by JSON:API's `{ "errors": [ ... ] }`. The part worth keeping
survived intact — `ERROR_CODES` in `packages/schemas` is still the whole vocabulary, still thrown
by name and branched on by name, and a client still MUST NOT branch on prose. The fields were
renamed rather than rethought: `statusCode` to `status` (a string), `error` to `title`, `message`
to `detail`, `requestId` to `id`.
**Source:** design discussion, 2026-09-03, on whether everything crossing the wire is shared.

## Objective

The error envelope and the error-code vocabulary are declared once, in `packages/schemas`, and both
apps read them from there. Renaming a code that `apps/web` branches on becomes a compile error
instead of a silent fall-through to the generic message, and every failure response — including one
that is not this API answering — reaches the caller as an `ApiError` rather than as a cast that
checked nothing or an exception nothing catches.

## Why

`packages/schemas` already holds every request and response body on every route. `auth.schema.ts`
is a pure re-export; `users.schema.ts` and `hotels.schema.ts` add only local derivations and DB→wire
mappers. On the web, all nine typed API calls take their shape from `schemas`.

The error envelope is the exception, and it is the most-transmitted shape in the API — every non-2xx
on every route. It is declared in `apps/api/src/utils/errors.ts` and **restated by hand** in
`apps/web/src/lib/api.ts:46` as `{ code?: string; message?: string }`. It is the last hand-declared
wire shape in `apps/web`.

`errors.ts` already states the intent:

> A new error MUST be declared here rather than thrown inline, so this list stays the whole
> vocabulary a client has to understand.

The client does not import that list. `HotelFormDialog.tsx:42-43` compares bare string literals:

```ts
if (error.code === "ERR_USER_NOT_FOUND")
  return t("admin.hotels.form.errors.ownerNotFound");
if (error.code === "ERR_HOTEL_ALREADY_OWNED")
  return t("admin.hotels.form.errors.alreadyOwned");
```

Rename either code and the web still typechecks, still builds, still renders. It falls through to
the generic error and nothing catches it. This is the same failure `email.ts` was written to
prevent — a contract owned by one app, restated as a bare literal in the other — and the same fix
applies: share the rule, not a copy of it.

### It has already drifted

`apps/web/tests/msw/handlers.ts:14` mocks a 401 as `{ code: 'ERR_UNAUTHENTICATED', ... }`. The API
sends `ERR_AUTHENTICATION_REQUIRED`. `ERR_UNAUTHENTICATED` is not in the registry and never was.

Nothing breaks, because `auth-context.tsx:33` catches any failure from `/auth/me` and resolves
`null` without reading `code`. But the fixture that stands in for the API in every web test asserts
a vocabulary the API does not speak. The drift predicted above is already in the repository.

### The envelope is also being truncated

`errorResponseSchema` carries `statusCode`, `code`, `error`, `message` and `requestId`. `ApiError`
keeps three of those and drops `requestId` — the one field that would let a failure the hotel
manager reports be found in the logs. Nothing decided to discard it; it was never transcribed.

### And the shape is asserted, never checked

`api.ts:43` calls `await response.json()` unconditionally, then casts the result. Neither step can
fail gracefully:

- A response that is not JSON — a gateway's HTML 502, a captive portal, a proxy timeout page —
  throws a `SyntaxError` out of `request()`. No `errorMessageFor` recognises it, so it surfaces as
  the generic message at best and an unhandled rejection at worst.
- A response that is JSON but not an envelope is cast to one anyway, so `code` and `message` are
  read off whatever arrived.

This is in scope because this spec creates the obligation. Replacing the cast with a read typed as
`ErrorResponse` makes a claim about the body; a parse that can throw, and a cast that checks
nothing, are what would leave that claim unverified. Tightening the type while the parse beneath it
still blows up would be the worse of the two states.

## The vocabulary is open, and the design MUST respect that

`code` is not a closed set. `apps/api/tests/app.test.ts:101` and `utils/errors.test.ts:109,141`
assert `FST_ERR_VALIDATION` on the wire — Fastify sets its own code on validation failures, and
`errorHandler` passes it through untouched. A rate-limit or plugin error can do the same.

So `ApiError.code` MUST NOT be typed as a union of the registry's codes. That type would claim the
wire cannot carry `FST_ERR_VALIDATION`, which it demonstrably does, and every honest read would
need a cast.

The checking therefore comes from **named constants at the comparison sites**, not from narrowing
the field:

- Typo a code and the property does not exist — compile error.
- Rename a code's value and every site follows it — no breakage, which is the point.
- Rename a code's key and every site fails to compile — loud, not silent.
- An unrecognised code from Fastify still round-trips as the plain string it is.

## What changes

**`packages/schemas`**

- New `src/errors.ts`, exported from the barrel. It holds:
  - `ERROR_CODES`, a `const` object mapping a name to its wire string — every `ERR_*` currently
    declared in `apps/api/src/utils/errors.ts`, plus `ERR_INTERNAL` and `ERR_UNSPECIFIED`, which are
    on the wire today as bare consts.
  - `ErrorCode`, the union derived from it.
  - `errorResponseSchema` and `ErrorResponse`, moved from `apps/api/src/utils/errors.ts:11`.

**`apps/api`**

- `utils/errors.ts` imports `errorResponseSchema` rather than declaring it, and every `createError`
  call names its code as `ERROR_CODES.X` rather than as a literal. `INTERNAL_CODE` and
  `UNSPECIFIED_CODE` go, replaced by the shared entries.
- The `$id: 'Error'` annotation and the `errorResponse` ref map stay where they are. They are
  Fastify wiring — `addSchema` registration and per-route `Type.Ref` descriptions — not contract,
  and `apps/web` has no use for either.

**`apps/web`**

- `lib/api.ts` drops the inline `{ code?: string; message?: string }` and reads the response as
  `ErrorResponse`, through a guard that returns it only when the body actually is one. A body that
  is not gets the sentinel below rather than having its fields read off blind.
- `lib/api.ts` parses defensively: a body that is not JSON MUST NOT throw out of `request()`. Both
  outcomes become an `ApiError` carrying the real HTTP status —
  - **not ok, unparseable or not an envelope** — `ERROR_CODES.UNKNOWN`, since something that is not
    this API answered;
  - **ok, unparseable** — also an `ApiError`, never `return undefined as T`. A 2xx whose body cannot
    be read is a failure, and handing the caller `undefined` typed as `T` would be a quieter defect
    than the `SyntaxError` it replaces.

  The 204 branch is untouched: no body is the contract there, not a failure to read one.

- `ApiError` carries `requestId`, optional because a body that is not an envelope has none.
- `HotelFormDialog.tsx:42-43` compares against `ERROR_CODES` entries.
- `tests/msw/handlers.ts` builds error bodies through a helper typed as `ErrorResponse`, so a
  fixture cannot omit a field the client now reads, and `ERR_UNAUTHENTICATED` is corrected to
  `ERROR_CODES.AUTHENTICATION_REQUIRED`.
- New `tests/lib/api.test.ts`. There is no test for `request()` or `ApiError` today, which is why
  both defects above went unnoticed. It covers the envelope round-trip including `requestId`, a
  `FST_ERR_VALIDATION` 400, a non-JSON 502, a JSON-but-not-envelope 4xx, a non-JSON 200, and the
  204 branch.

## Decisions

- **`ApiError.code` stays `string`.** Argued above: the wire carries codes the registry does not
  own, and a closed union would be a false statement about it.
- **`ERR_UNKNOWN` is kept, and declared.** `api.ts:49` invents it today when a JSON body arrives
  with no `code`. It is a genuine case — something that is not this API answering — and reusing
  `ERR_UNSPECIFIED` would conflate it with a server-side 4xx raised outside the registry, which is a
  different situation with a different cause. It goes in `ERROR_CODES` marked as client-side only,
  never sent by `apps/api`.
- **One sentinel covers every unreadable body, not one per cause.** An HTML 502, a JSON body missing
  `code`, and an unparseable 200 all become `ERR_UNKNOWN`. They differ only in the HTTP status,
  which `ApiError` already carries, and a second code would need a branch nothing would ever take.
- **The guard checks the shape, it does not validate the schema.** `code` and `message` being
  strings on an object is the whole test. Running `errorResponseSchema` against the body would put
  a validator in `apps/web`'s bundle to check a response the API already validated on the way out,
  and would reject a well-formed envelope that gained a field.
- **The shared file holds codes and the envelope, nothing else.** Not `X-CSRF-Token`, not `/v1`, not
  the route paths. See "Out".

## What is kept, deliberately

- **`apps/api/tests/types.ts` keeps its hand-declared `ErrorResponse`.** Its own comment gives the
  reason: "Declared, not inferred: `json()` defaults to `any`, so an untyped read of a dropped field
  silently compares undefined." A test asserting against the same declaration the code serialises
  from cannot catch a field being dropped from both. That duplication is the test's whole value and
  MUST NOT be collapsed into the shared type.
- **`errorHandler`'s two branches.** The 5xx path still withholds `error.message` and substitutes
  `ERR_INTERNAL`; the 4xx path still passes both through. Only where the code strings come from
  changes.

## What this accepts

This is the one place the spec changes behaviour rather than only moving declarations. Before, an
unreadable body threw a `SyntaxError`; after, it raises an `ApiError` the UI renders as the generic
message. That is the intended trade — a failure the app can describe beats one it cannot — but it
means a malformed response is now reported to the user rather than reaching the console as an
unhandled rejection. `requestId` is what makes such a report actionable, and it is absent from
exactly these bodies. The signal to revisit is a support report the logs cannot locate.

## Success criteria

1. `errorResponseSchema` is declared once, in `packages/schemas`, and `apps/api` serialises every
   error response from it.
2. No file in `apps/web` declares an error shape of its own.
3. Every `createError` in `apps/api/src/utils/errors.ts` names its code through `ERROR_CODES`.
4. Every error-code comparison in `apps/web` names its code through `ERROR_CODES`. No bare `'ERR_*'`
   literal remains outside `packages/schemas`.
5. `ApiError` exposes `requestId`, and `apps/web`'s msw fixtures produce complete envelopes.
6. `apps/web/tests/msw/handlers.ts` no longer references `ERR_UNAUTHENTICATED`.
7. `FST_ERR_VALIDATION` still round-trips to `ApiError.code` with no cast, and
   `apps/api`'s existing assertions on it are unchanged.
8. No response body reaches `request()`'s caller as a thrown `SyntaxError`. A non-JSON 502, a
   JSON-but-not-envelope 4xx and an unparseable 200 each raise an `ApiError` carrying the real
   status and `ERR_UNKNOWN`.
9. A 204 still resolves with no body, and no error is raised for one.
10. `apps/api`'s suite is unchanged — this moves declarations, it does not alter any response.

## Out

Each of these crosses the wire and stays where it is. Recorded so the omissions read as decisions.

- **Health responses.** `readyResponseSchema` and `liveResponseSchema` are on the wire, but
  `apps/web` is not a consumer — monitoring is. The bar is "genuinely shared between the two apps",
  and these are not.
- **Path parameters.** `userParametersSchema` and `hotelScopeParametersSchema` are contract, but
  `apps/web` builds paths as template literals, so there is nothing client-side for them to check.
- **`X-CSRF-Token` and `/v1`.** Both fail loudly and immediately if they disagree — a 403 on the
  first mutation, a 404 on every request — and both are already pinned by tests on each side. For
  `/v1` the duplication is load-bearing: the point of a `/v2` is that the API serves both while a
  client migrates, and a shared constant would repoint `apps/web` the moment it rebuilt.
- **The route path strings.** `api.ts:56` already records this as a knowing trade.
- **Replacing zod with TypeBox in `apps/web`'s forms.** Separately assessed and rejected:
  `@hookform/resolvers/typebox` targets `@sinclair/typebox@0.25` against this workspace's
  `typebox@1.3.22`, v1 implements no Standard Schema, three of the four forms deliberately validate
  a shape the API does not accept, and TypeBox has no per-constraint message for the i18n keys every
  field carries.
- **`openapi.ts:37`'s hardcoded `'sid'` and `'X-CSRF-Token'`.** A real duplication against
  `utils/auth.ts:12`, but entirely inside `apps/api` and unrelated to `packages/schemas`. Its own
  commit, or none.
