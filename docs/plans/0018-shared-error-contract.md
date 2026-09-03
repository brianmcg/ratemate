# Implementation Plan: The error contract moves to `packages/schemas` (spec 0018)

## Overview

Implements `docs/specs/0018-shared-error-contract.md`. The error envelope and the error-code
vocabulary stop being declared in `apps/api` and restated in `apps/web`, and the read beneath them
stops being an unchecked cast over a parse that can throw.

Small in lines, and almost all of it is a move. The one behaviour change — an unreadable response
body becoming an `ApiError` instead of a `SyntaxError` — is isolated in its own task so a regression
there cannot hide inside the move.

Branch: `feat/shared-error-contract`, cut from `0433f8a`, the commit that adds spec 0018 to `main`.

## Architecture decisions

- **`apps/api` adopts the shared declaration before `apps/web` does.** Task 1 touches
  `packages/schemas` and `apps/api` only; `apps/web` still compiles against its own inline type
  throughout. That makes Task 1 a pure move with `apps/api`'s existing suite as its proof — every
  code assertion in `tests/utils/errors.test.ts` and `tests/app.test.ts` must pass untouched.
- **Adopting the type and fixing the parse are separate tasks.** They are the same fifteen lines of
  the same function, which argues for one commit — but Task 2 changes no behaviour and Task 3 is the
  only place in the spec that does. Splitting them means the diff that alters what a caller sees is
  the small one, next to the tests that pin it.
- **`ERROR_CODES` is a runtime import in `apps/web`, and that needs measuring.**
  `packages/schemas/CLAUDE.md` requires schemas be imported `type`-only so `typebox` stays out of the
  browser bundle, and that any new runtime export be dependency-free with the bundle re-measured
  otherwise. `src/errors.ts` has exactly `src/email.ts`'s shape — a plain value (`ERROR_CODES`)
  beside a TypeBox one (`errorResponseSchema`) — and `email.ts` is measured to tree-shake cleanly at
  +3.4KB with zero `typebox`. The precedent holds, but it is a precedent, not a guarantee. The
  Phase 2 checkpoint measures it.
- **The guard checks shape, not schema.** Per spec: an object whose `code` and `message` are strings.
  Running `errorResponseSchema` client-side would put a validator in the bundle to re-check what
  `apps/api` already validated on the way out, and would reject a well-formed envelope that gained a
  field.
- **`apps/api/tests/types.ts` is not touched.** Its hand-declared `ErrorResponse` is deliberate and
  its own comment says why: a test asserting against the same declaration the code serialises from
  cannot catch a field being dropped from both.
- **Each task is committed before the next begins.**

## Task List

### Phase 1: the shared declaration, and `apps/api` reads it

- [x] Task 1: `packages/schemas/src/errors.ts`, and `apps/api` stops declaring its own
  - new `src/errors.ts` exporting:
    - `ERROR_CODES`, a `const` object keyed without the prefix, so that `AUTHENTICATION_REQUIRED`
      carries `'ERR_AUTHENTICATION_REQUIRED'`. Fifteen entries: the twelve currently in
      `apps/api/src/utils/errors.ts`, plus `INTERNAL` and `UNSPECIFIED` — on the wire today as bare
      consts — and `UNKNOWN`, marked client-side only and never sent by `apps/api`
    - `ErrorCode`, the union derived from it
    - `errorResponseSchema` and `ErrorResponse`, moved from `apps/api/src/utils/errors.ts:11`
  - `ERROR_CODES` MUST NOT import from `typebox`, so the value half of this file stays
    tree-shakeable — same separation `email.ts` already relies on
  - re-export from `src/index.ts`; `packages/schemas/CLAUDE.md`'s project map gains its line
  - `apps/api/src/utils/errors.ts` imports `errorResponseSchema` instead of declaring it, and every
    `createError` names its code as `ERROR_CODES.X`. `INTERNAL_CODE` and `UNSPECIFIED_CODE` go
  - `$id: 'Error'` and the `errorResponse` ref map stay put — Fastify wiring, not contract
  - `pnpm --filter schemas run build` before typechecking either app: consumers read `dist/`

### Checkpoint: Phase 1

- [x] `pnpm run {typecheck,lint,format:check,test,build}` passes at the root
- [x] `apps/api`'s suite passes **with no test edited**. Every existing code assertion —
      `ERR_HOTEL_NOT_FOUND`, `ERR_RATE_LIMIT_EXCEEDED`, `ERR_INTERNAL`, `ERR_ROUTE_NOT_FOUND`,
      `ERR_UNSPECIFIED`, `FST_ERR_VALIDATION` — still holds, which is what proves this a move
      (256/256, zero test files touched)
- [x] `tests/utils/errors.test.ts`'s 400/429/500 body assertions still pass, so the envelope did not
      lose a field in the move. `fast-json-stringify` drops what the schema does not declare, so a
      field lost here would vanish from the wire rather than fail
- [x] The generated OpenAPI document still carries one `Error` definition, referenced rather than
      copied per response — `tests/` already asserts the `$ref`
- [x] `grep` finds no bare `'ERR_` literal in `apps/api/src/`

### Phase 2: `apps/web` reads the shared contract

- [x] Task 2: adopt the type and the vocabulary, no behaviour change
  - `lib/api.ts` drops the inline `{ code?: string; message?: string }` and reads `ErrorResponse`;
    `ApiError` gains `requestId` (optional) and its `'ERR_UNKNOWN'` literal becomes
    `ERROR_CODES.UNKNOWN`. The unchecked cast and the bare `response.json()` stay for now — Task 3
  - `HotelFormDialog.tsx:42-43` compares against `ERROR_CODES.USER_NOT_FOUND` and
    `ERROR_CODES.HOTEL_ALREADY_OWNED`
  - `tests/msw/handlers.ts` gains a helper building error bodies as `ErrorResponse`, so a fixture
    cannot omit a field the client now reads; `ERR_UNAUTHENTICATED` becomes
    `ERROR_CODES.AUTHENTICATION_REQUIRED`
  - new `tests/lib/api.test.ts` covering what exists today: the envelope round-trip including
    `requestId`, a `FST_ERR_VALIDATION` 400 reaching `ApiError.code` uncast, and the 204 branch
  - `ApiError.code` stays `string` — a union would deny `FST_ERR_VALIDATION`, which is on the wire
  - beyond plan: the Phase 2 checkpoint's own grep (no bare `'ERR_` anywhere in `apps/web/`, tests
    included) caught two more drifted fixtures the Phase 1 audit missed —
    `RegisterPage.test.tsx`/`LoginPage.test.tsx` mocked `ERR_RATE_LIMITED`, which apps/api has never
    sent (`ERR_RATE_LIMIT_EXCEEDED`); harmless today since neither page branches on `code` for a 429,
    but now corrected through the same `mockErrorResponse` helper
  - beyond plan: `HotelFormDialog`'s two `ERROR_CODES` branches had no test at all before this task;
    added two to `HotelsSection/index.test.tsx`. Doing so surfaced a pre-existing test-harness
    artifact — a prior test in the file unmounts with a Select or Dialog still open, and jsdom
    carries the resulting pointer-events lock into the next test that clicks inside a fresh
    combobox — worked around with `pointerEventsCheck: Never` on the two new tests' `userEvent`
    instances, since the interaction is proven to succeed in isolation

### Checkpoint: Phase 2

- [x] `pnpm run {typecheck,lint,format:check,test,build}` passes at the root (256 api + 44 web)
- [x] **The built bundle contains no `typebox`**, and the delta from importing `ERROR_CODES` at
      runtime is of `email.ts`'s order. Measured, not assumed — this is the rule
      `packages/schemas/CLAUDE.md` sets for a new runtime export, and `errors.ts` is the first one
      added since it was written. Measured: +592B, zero `typebox` in the bundle (`email.ts`: +3.4KB)
- [x] `grep` finds no bare `'ERR_` literal anywhere in `apps/web/` — src, tests and fixtures alike
- [x] No file in `apps/web` declares an error shape of its own
- [x] The admin hotels dialog still shows the owner-not-found and already-owned messages, proved
      against a fixture built from `ERROR_CODES` rather than a literal (two new tests, both passing)

### Phase 3: the read becomes honest

- [x] Task 3: parse defensively, guard the shape
  - a type-predicate guard, `isErrorResponse(value): value is ErrorResponse` — an object whose
    `code` and `message` are strings. Not a schema check; see the decision above. (Implemented as a
    predicate rather than literally returning `ErrorResponse | undefined` as first sketched; the
    call site — `isErrorResponse(data) ? data : undefined` — produces the same union either way)
  - `response.json()` no longer throws out of `request()`: a new `parseJsonBody()` catches the parse
    and returns `undefined` on failure — unambiguous, since JSON itself has no `undefined`. Both
    outcomes become an `ApiError` carrying the real HTTP status:
    - **not ok**, unparseable or not an envelope → `ERROR_CODES.UNKNOWN`
    - **ok**, unparseable → also an `ApiError`, never `return undefined as T`. Handing a caller
      `undefined` typed as `T` is a quieter defect than the `SyntaxError` it replaces
  - the 204 branch is untouched: no body is the contract there, not a failure to read one
  - one sentinel covers every unreadable body. They differ only by HTTP status, which `ApiError`
    already carries
  - `tests/lib/api.test.ts` gains the failure modes: a non-JSON 502, a JSON-but-not-envelope 4xx,
    and a non-JSON 200 (6 tests total, up from 3)

### Checkpoint: Phase 3

- [x] `pnpm run {typecheck,lint,format:check,test,build}` passes at the root (256 api + 47 web)
- [x] No response body reaches `request()`'s caller as a thrown `SyntaxError`. Each of the three
      failure modes raises an `ApiError` with the real status and `ERR_UNKNOWN`
- [x] A 204 still resolves with no body and raises nothing
- [x] A well-formed envelope is unaffected — `code`, `message` and `requestId` all still arrive
- [x] `apps/api`'s suite is untouched by this phase (no file under `apps/api` touched; 256/256 held)

### Phase 4: the record

- [x] Task 4: correct the docs the move invalidates
  - `apps/api/CLAUDE.md:81` — the vocabulary is no longer "that file"; it is `packages/schemas`,
    and `apps/api` is one of two readers
  - `apps/api/CLAUDE.md:88-89` — `errorResponseSchema` still governs what `fast-json-stringify`
    writes and must still agree with `errorHandler`, but it is declared elsewhere now. The `$id`
    registration and the ref map are still `apps/api`'s
  - `apps/web/CLAUDE.md:53` — `ApiError` is built from more than `code`/`message`, and a failed
    request now covers a response that is not this API answering
  - `apps/web/CLAUDE.md:50` — the "MUST NOT restate a body shape locally" rule extends to the error
    shape, which is the case that had escaped it
  - `packages/schemas/CLAUDE.md` — the project-map line for `src/errors.ts` (added in Task 1) and,
    if the Phase 2 measurement moved it, the recorded bundle figure — done in Tasks 1 and 2
    respectively, not repeated here
  - spec 0018's `**Status:**` line

### Checkpoint: Phase 4

- [x] `pnpm run {typecheck,lint,format:check,test,build}` passes at the root (256 api + 47 web)
- [x] No `CLAUDE.md` still describes the error contract as living in `apps/api`
- [x] Spec 0018 reads as implemented, on this branch, awaiting review — not as a draft

## Out

Carried from the spec, so nothing here is mistaken for an oversight: health response schemas, path
parameter schemas, `X-CSRF-Token`, `/v1`, the route path strings, replacing zod with TypeBox in
`apps/web`'s forms, and `openapi.ts:37`'s hardcoded `'sid'`/`'X-CSRF-Token'`.
