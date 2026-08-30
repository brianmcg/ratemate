# Implementation Plan: OpenAPI documentation

**Spec:** `docs/specs/0005-openapi-documentation.md`
**Branch:** `feat/openapi-documentation`, from the commit that added the spec.

## Overview

The API already describes itself. Seventeen routes declare params, body, querystring and every
error status they answer, in JSON Schema, because spec 0004 made that the validation format.
This plan publishes that description and deletes the hand-maintained copy of it.

Four phases. Phase 1 produces a correct document with no route edits. Phase 2 makes it
readable. Phase 3 serves it and decides who may read it. Phase 4 removes the collection and
records the conventions.

## Architecture decisions

Five questions were settled by measurement before this plan was written. A probe registered
`@fastify/swagger` against this project's own `ajvOptions` and `createSchemaController()`.

1. **Two packages, not one.** `@fastify/swagger@9.8.1` generates the document.
   `@fastify/swagger-ui@6.1.1` serves the UI and pulls in `@fastify/static`. Phase 1 needs
   only the first.
2. **`addSchema` with an `$id` produces a `$ref`, and the default name is wrong.** A registered
   schema lands in `components.schemas` and every route referencing it emits
   `{"$ref": "#/components/schemas/..."}`. The name defaults to **`def-0`**. Naming it `Error`
   requires `refResolver.buildLocalReference` returning `json.$id`. Without that line the
   document is correct and unreadable.
3. **The `$ref` resolves at runtime.** A 404 through a `Type.Ref('Error')` response serialized
   all five fields. This was the spec's stated fail-open risk (R3); the mechanism works, and
   the risk narrows to getting the `$id` wrong.
4. **A 204 already documents as empty.** `204: Type.Null()` emits `{"description": ...}` with
   no `content` key. Spec R4 needs **no code change** -- only a description and a test. The
   obligation carried from `docs/plans/0004` is already met by the code that plan shipped.
5. **Every response says "Default Response" unless told otherwise.** A description is set per
   route with `Type.Ref('Error', { description })` or `Type.Null({ description })`.

Decision 5 drives the shape of Task 2. There are 66 inlined `NNN: errorResponseSchema` entries.
Writing a description onto each by hand is 66 edits and 66 chances to disagree. Instead one
helper in `src/utils/errors.ts` maps a status to its `$ref` and its description, and a route
declares `...errorResponses(400, 401, 429)`. That satisfies R3, gives every error a real
description, and shrinks five route files at the same time.

## Dependency graph

```text
T1 add @fastify/swagger, serve the document      (no route edits)
     │
T2 shared Error component + errorResponses()     (66 entries become 17 calls)
     │
     ├── T3 tags and summaries ......... 5 route files, no behaviour
     │        │
     │   T4 security schemes + 204 descriptions
     │        │
     │   ── Checkpoint A: the document is correct and readable ──
     │        │
     ├── T5 swagger-ui + a CSP scoped to its routes
     │        │
     │   T6 env gate, absent under production
     │        │
     │   ── Checkpoint B: served, and only where intended ──
     │        │
     └── T7 delete docs/postman, verify the Postman import
              │
         T8 CLAUDE.md, archive the plan
              │
         ── Checkpoint C: complete ──
```

---

## Phase 1: The document

### Task 1: Add the generator and serve the document

**Description:** Add `@fastify/swagger`. Register it in `buildApp()` before the routes, so
every route is registered after it and appears. Serve the document as JSON. No route schema is
edited in this task: the point is to see what 17 undecorated routes produce.

Registration order matters. `@fastify/swagger` collects routes as they register, so it MUST
precede `healthRoutes`, `authRoutes`, `hotelRoutes` and `userRoutes`.

**Acceptance criteria:**

- [x] `@fastify/swagger` is a dependency.
- [x] `buildApp()` registers it, awaited, before the first route plugin.
- [x] The document is served as JSON at a path recorded in the spec, and `app.swagger()`
      returns an object with all 17 operations.
- [x] A test asserts the operation count and that each of the five prefixes is present.

**Verification:**

- [x] `yarn typecheck`, `yarn lint`, `yarn format:check`, `yarn test`, `yarn build`.
- [x] The document parses as OpenAPI 3.
- [x] Removing a route from `src/routes/index.ts` drops it from the document. Confirm by hand;
      do not commit it.

**Dependencies:** None.
**Files likely touched:** `package.json`, `yarn.lock`, `src/app.ts`, `tests/app.test.ts`
**Estimated scope:** Small.

---

### Task 2: One `Error` component, and a helper that references it

**Description:** Register `errorResponseSchema` with `$id: 'Error'` through `addSchema()`, set
`refResolver.buildLocalReference` to return `json.$id`, and replace the 66 inlined entries
with a helper.

The helper takes the statuses a route answers and returns the response map:

```ts
...errorResponses(400, 401, 403, 404, 429);
```

Each entry is `Type.Ref('Error', { description })`, with one agreed description per status. The
type provider derives the codes `reply.code()` accepts from the response map, so the helper's
return type MUST stay precise enough to keep that check. If it cannot be typed without
widening, keep the explicit per-status entries and add the descriptions by hand -- the shared
component is the requirement, the helper is the convenience.

**Acceptance criteria:**

- [x] `errorResponseSchema` carries `$id: 'Error'` and is registered with `addSchema()`.
- [x] `refResolver.buildLocalReference` returns `json.$id`, so the component is `Error` and not
      `def-0` (decision 2).
- [x] `components.schemas.Error` appears once; no route inlines the object.
- [x] Every error response carries a description that is not "Default Response".
- [x] `reply.code(404)` on a route that does not declare 404 is still a type error.

**Verification:**

- [x] `tests/utils/errors.test.ts` passes with **no edit to its assertions**. It pins the wire
      shape of a 400 and a 429 against real routes, and this task changes the serialization
      path for every error body in the API.
- [x] `grep -c '"\$ref"' ` on the document shows 66 references to one definition.
- [x] Renaming the `$id` and leaving one `Type.Ref('Error')` behind fails a test rather than
      truncating a body. Confirm by hand; do not commit it.
- [x] All five gates.

**Dependencies:** T1.
**Files likely touched:** `src/utils/errors.ts`, `src/app.ts`, all five `*.routes.ts`,
`tests/utils/errors.test.ts`
**Estimated scope:** Large. It touches every route file, and it is the task that can break the
error contract silently.

---

## Phase 2: Make it readable

### Task 3: Tags and summaries

**Description:** Add `tags` and `summary` to all 17 routes. Tags are `Health`, `Auth`,
`Hotels`, `Rooms`, `Users`. Add `description` to the two routes whose behaviour is not evident
from the path: `me` as a hotel id, and another tenant's hotel answering 404 rather than 403.

**Acceptance criteria:**

- [x] Every operation has a tag and a summary.
- [x] The document groups into exactly five tags.
- [x] A test asserts no operation is missing either field, so a route added later fails rather
      than appearing untitled.

**Verification:** All five gates. The document renders as five groups.
**Dependencies:** T2.
**Files likely touched:** five `*.routes.ts`, `tests/app.test.ts`
**Estimated scope:** Medium. Seventeen routes, three lines each.

---

### Task 4: Security schemes, and the 204 descriptions

**Description:** Declare the session cookie and the CSRF token as security schemes, and mark
`auth/register` and `auth/login` as the two exempt routes. Add a description to each of the
three 204 responses.

The 204 bodies do **not** change: decision 4 measured that `Type.Null()` already documents as
empty. This task adds the description and the test that pins it.

**Acceptance criteria:**

- [x] `components.securitySchemes` declares `sid` as a cookie and `X-CSRF-Token` as a header.
- [x] Every route except the two health probes, `auth/register` and `auth/login` requires the
      cookie. Every mutating route except those two also requires the token.
- [x] The three 204 operations carry a description and no `content` (spec R4).

**Verification:**

- [x] All five gates.
- [x] A test asserts the three 204 operations have no `content` key.

**Dependencies:** T3.
**Files likely touched:** `src/app.ts`, `src/routes/auth/auth.routes.ts`,
`src/routes/hotels/hotels.routes.ts`, `src/routes/rooms/rooms.routes.ts`, `tests/app.test.ts`
**Estimated scope:** Small.

---

### Checkpoint A: after Tasks 1-4

- [x] All five gates pass, and every suite passes when run alone.
- [x] The document is complete, grouped, and every response is described.
- [x] The error contract is unchanged on the wire.
- [ ] Review with Brian before Phase 3. Task 2 is the one worth a second pair of eyes.

---

## Phase 3: Serving it

### Task 5: Swagger UI, with a CSP that does not leak

**Description:** Add `@fastify/swagger-ui` and register it. Helmet's default CSP blocks the
inline styles and scripts the UI serves, so a policy MUST be set for the documentation routes
only.

The global policy MUST NOT be relaxed. `nosniff` and the CSP on JSON responses are two of the
things stopping a browser rendering an API response as HTML.

Set `config: { rateLimit: false }` on the documentation routes: a UI page issues several
requests to render, and reading the docs SHOULD NOT spend a caller's allowance.

**Acceptance criteria:**

- [x] `@fastify/swagger-ui` is a dependency and the UI renders.
- [ ] The browser console reports no CSP violation on the docs page. _Proven statically: see the
      deviation below. A real browser load is still Brian's to confirm._
- [x] A request to any `/v1` route still carries the unrelaxed global policy.
- [x] ~~A test asserts the CSP header **differs**~~ -- inverted. A test asserts the two carry the
      **same** header, because no relaxation turned out to be needed.

**Verification:** All five gates, plus the UI loaded in a real browser.
**Dependencies:** T4.
**Files likely touched:** `package.json`, `yarn.lock`, `src/app.ts`, `tests/app.test.ts`
**Estimated scope:** Medium. The CSP scoping is the whole of it.

---

### Task 6: Gate exposure on the environment

**Description:** Add a variable to the TypeBox schema in `src/utils/env.ts` and to
`.env.example`. It MUST default to served outside production and absent under
`NODE_ENV=production`.

Absent means the routes are not registered. A 403 reports that documentation exists; an
unregistered path reports nothing.

**Acceptance criteria:**

- [x] The variable is declared in `src/utils/env.ts` and `.env.example`.
- [x] Under `NODE_ENV=production` with no override, the docs paths 404 and the document is not
      built.
- [x] Setting the variable serves them under production too.
- [x] `tests/utils/env.test.ts` covers the default in both shapes, as it does for the rest.

**Verification:**

- [x] All five gates.
- [x] A test asserts the docs route 404s under a production-shaped environment.

**Dependencies:** T5.
**Files likely touched:** `src/utils/env.ts`, `.env.example`, `src/app.ts`,
`tests/utils/env.test.ts`, `tests/app.test.ts`
**Estimated scope:** Small.

---

### Checkpoint B: after Tasks 5-6

- [x] All five gates pass, and every suite passes when run alone.
- [x] The UI renders; the global CSP is untouched.
- [x] The document is absent under a production environment, and its absence is tested.

---

## Phase 4: Removal

### Task 7: Delete the collection, and prove the replacement

**Description:** Delete `docs/postman/`. Before deleting it, import the generated document into
Postman and walk the flow it replaces: register, log in, create a hotel.

This is the task that spends what spec R6 decided. The walkthrough's 34 requests, its chained
variable capture and its tenant-isolation folder go. Those assertions are pinned by
`tests/routes/hotels/hotels.operator-traversal.test.ts` and the `another hotel room cannot be
read / patched / deleted` tests, so coverage does not move. Manual reproduction does.

**Acceptance criteria:**

- [ ] The document imports into Postman and produces a grouped collection. _Not run: Brian
      authorised the delete without it. See the deviation below._
- [ ] Register, log in and create a hotel succeed without editing a generated request by hand.
      _Not run. The document was checked to carry everything the flow needs; that is a proxy,
      not the walk._
- [x] `docs/postman/` is deleted.
- [x] No file in `src/`, `tests/`, `README.md` or `CLAUDE.md` refers to it.

**Verification:** All five gates. The Postman walk is manual and MUST be done before the
delete is committed.
**Dependencies:** T4 for the security schemes; T6 for a served document.
**Files likely touched:** `docs/postman/` (deleted)
**Estimated scope:** Small, and irreversible in the sense that rebuilding the walkthrough means
writing it again.

---

### Task 8: Record the conventions, archive the plan

**Description:** Update `CLAUDE.md`, and move this plan to `docs/plans/0005-openapi-documentation.md`.

**Acceptance criteria:**

- [x] The project map drops `docs/postman/`, and the rule that its URLs MUST be updated with
      the routes goes with it.
- [x] The helmet note states the CSP that is configured, rather than warning about what would
      break.
- [x] "When adding a route or resource" requires a tag and a summary, and points at
      `errorResponses()` rather than an inlined schema.
- [x] "When adding or reading configuration" names the new variable.
- [x] `tasks/plan.md` is moved to `docs/plans/0005-openapi-documentation.md`, with a
      "Deviations as built" section filled in.

**Verification:** All five gates. `grep -ri postman` returns only the archived spec and plan.
**Dependencies:** T7.
**Files likely touched:** `CLAUDE.md`, `tasks/plan.md`
**Estimated scope:** Small.

---

### Checkpoint C: complete

- [ ] Every acceptance box in `docs/specs/0005-openapi-documentation.md` is ticked. **Ten of
      twelve.** The two open ones are the browser CSP check and the Postman import, both left
      deliberately: see the Task 5 and Task 7 deviations.
- [x] All five gates pass, and every suite passes when run alone.
- [x] The plan is archived and `tasks/plan.md` is gone.

---

## Risks and mitigations

- **The shared component fails open.** T2 changes the serialization path for every error body
  at once, and a `$ref` that does not resolve truncates rather than raises. The probe proved
  the mechanism works; the residual risk is a typo in an `$id`. Mitigation: T2 ships with the
  existing error tests unedited, and the deliberate-break check.
- **The type provider loses the response-code check.** `errorResponses()` returning a widened
  type would make `reply.code(418)` compile. Mitigation: the fallback in T2 is explicit
  per-status entries; the helper is not worth losing the check for.
- **CSP relaxed globally.** T5's whole risk. Mitigation: a test asserting the two paths carry
  different policies.
- **Exposure under a misread environment.** T6 is read once at boot and fails quietly the wrong
  way. Mitigation: the production-shape test, alongside the existing `env.test.ts` coverage.

## Open questions

None. Five were settled by probe before this plan was written; they are recorded under
"Architecture decisions" above. One of them removed work: R4 needs no code change.

## Deviations as built

### Task 1

**"Five prefixes" was wrong; there are four.** Rooms nest under hotels, so they carry no prefix
of their own. The document is 11 paths and 17 operations, and the test asserts both numbers
rather than a prefix count.

**Collection paths document with a trailing slash.** A route registered as `'/'` under a prefix
appears as `/v1/hotels/`, `/v1/hotels/{hotelId}/` and `/v1/hotels/{hotelId}/rooms/`. Both forms
serve -- Fastify registers the prefix with and without -- so this is cosmetic, but a generated
Postman collection will carry the slash. T3 SHOULD decide whether to normalise it.

**The room parameter is `{id}`, not `{roomId}`.** So a nested path reads
`/v1/hotels/{hotelId}/rooms/{id}`, which reads worse than it needs to next to `{hotelId}`.
Renaming it is a route change and belongs in T3, if it is wanted.

**`servers` is not declared.** Postman takes a collection's base URL from it. Without one an
imported collection carries relative URLs, which T7 will notice. Declaring it needs a public
base URL, which is configuration: folded into **T6**, not left to T7.

**`config: { rateLimit: false }` was set here, not in T5.** The plan put it in T5, but a
documentation route that can answer 429 MUST declare that status, and this one declares no
error responses. Setting it now keeps the contract correct rather than shipping a route whose
document disagrees with its behaviour.

**Two files the task list did not name.** `src/openapi.ts` holds the generator's options,
mirroring `src/schema-compilers.ts` -- the app builder does not carry compiler or generator
configuration. `src/routes/docs/` holds the route that serves the document, so T5 and T6 have a
module to extend rather than a route declared inline in `buildApp()`.

### Task 2

**The helper was replaced by a per-status constant, and the plan's fallback was taken.** The
plan allowed reverting to explicit entries if `errorResponses()` widened the response map. It
did not widen it -- but it did not derive it either. Removing the
`as Record<Statuses[number], ...>` assertion collapsed the accepted codes to `200`, which means
the spread contributed nothing to the type and the assertion was the only thing the
response-code check rested on. An unchecked assertion holding up a safety property is worse
than the 50 lines it saved.

`src/utils/errors.ts` now exports `errorResponse`, keyed by status, and a route writes
`400: errorResponse[400]`. TypeScript derives `'200 | 400 | 401 | 403 | 429'` with no assertion
anywhere. The generated document is byte-identical -- 2055 lines, diffed before and after --
and no test changed, because the tests assert the document rather than how it is built.

**Not every response over 400 is the error envelope.** `GET /health/ready` answers 503 with
`readyResponseSchema`, which is correct: a probe reports dependencies, not an error. The first
version of the coverage test asserted every response at 400 or above was a `$ref` to `Error`,
and that route failed it. The test now looks for an **inlined envelope** -- a response carrying
`requestId` in its own properties -- which is the thing the requirement forbids.
`readyResponseSchema` gained a description so it no longer reads "Default Response".

**The `$id` is a constant, so the plan's break scenario cannot arise from a rename.** Both the
schema and every `Type.Ref` read `ERROR_SCHEMA_ID`. The check was run by changing the literal
instead: all eight assertions in `tests/utils/errors.test.ts` fail, so an unresolved reference
fails loudly rather than truncating a body.

**XO and Prettier disagree on `@stylistic/function-paren-newline` for a multi-line arrow passed
to a call.** Prettier wraps at 100 characters, and XO then refuses the wrap. Three helpers were
restructured into method chains or an extracted `const` to satisfy both. T3 edits the same
files and will meet it again.

### Task 3

**The trailing slash stands.** T1 left the decision here. Normalising it means
`prefixTrailingSlash: 'no-slash'`, which stops serving `/v1/hotels/` -- and spec 0005 puts a
change to a route's URL out of scope. The document keeps the slash; a later spec MAY take it.

**`{id}` is renamed to `{roomId}`.** This is not a URL change: the same requests match, and only
the placeholder name and the `request.params` key move. It is worth doing because a generated
Postman variable called `id` sitting beside `hotelId` is a trap for whoever fills it in.

**The `me` rule went onto the parameter, not onto two routes.** The plan said to describe the
two routes whose behaviour is not evident from the path. Describing
`hotelScopeParametersSchema.hotelId` instead carries it to all eight operations beneath the
subtree, and keeps the wording in the file that decides the rule.

**XO refuses an apostrophe inside a single-quoted string**, and Prettier will not switch to
double quotes for it. Three summaries were reworded rather than escaped, which reads better
anyway.

**Two routes were missed on the first pass, and the new test named them.** `GET /v1/auth/me` and
`POST /v1/auth/logout` carry a `preHandler` above `schema`, so the edit anchored on `schema: {`
following a response map did not match them. `titles and groups every operation` failed with
both paths listed. The test earned its place before the task it belongs to was finished.

### Task 4

**A document-level default with two overrides, rather than `security` on all 17 routes.** The
default is the session cookie, because that is the rule for every route but four. Only the
exceptions are written down, so a route added later is documented as requiring a session rather
than as open. The failure direction matters more than the line count.

**`anonymous` needs an explicit type.** An empty array literal infers `never[]`, which does not
satisfy the security field. It is declared `Array<Record<string, string[]>>`.

**The new import belongs in the internal group.** `@api/openapi.js` sorts before
`@api/routes/...` and `@api/utils`, and XO refuses it above the relative imports. Four files
needed the import moved after they were edited.

### Task 5

**The premise of this task was wrong, and the requirement inverted.** The plan, following a
standing note in `CLAUDE.md`, said helmet's default CSP blocks the UI and a policy MUST be
configured for the documentation routes. It does not block it. `@fastify/swagger-ui` 6.1.1
serves a page with **no inline script at all**, and helmet's default `style-src` already carries
`'unsafe-inline'`. All seven subresources are same-origin and permitted by `default-src 'self'`,
and each was fetched and confirmed to answer 200.

So no CSP is configured. The test asserts the documentation page and a `/v1` route carry the
**same** header, plus that the page has no inline `<script>`, which is what makes the shared
policy sufficient. This removes the task's stated risk rather than mitigating it: a policy never
relaxed cannot leak.

`CLAUDE.md`'s warning is stale and MUST be corrected in T8 to say the UI needs no CSP change.

**`src/routes/docs/` is deleted.** `@fastify/swagger-ui` serves `${routePrefix}/json` itself, so
the hand-rolled route from T1 would be a second registration at the same path. T1 needed it
because `@fastify/swagger` alone serves nothing.

**The rate-limit exemption needs an `onRoute` hook.** swagger-ui declares its own routes, so
`config: { rateLimit: false }` cannot be written onto them. A hook matching the prefix sets it,
and it MUST be registered before swagger-ui or it sees none of them.

### Task 6

**The gate is a plugin taking the flag, not a branch inside `buildApp()`.** `env` is parsed at
import and cannot be varied per test, so a branch reading `env.DOCS_ENABLED` inside `buildApp()`
would leave the disabled path testable only by spawning a child process with a production-shaped
environment. `docsPlugin({ enabled })` moves the decision to something a test can call both ways,
on a bare Fastify instance needing neither postgres nor redis.

The acceptance criterion is therefore met by two tests rather than one:
`tests/routes/docs/docs.test.ts` proves the plugin registers nothing when disabled, and
`tests/utils/env.test.ts` proves the production shape defaults it off. Together they are the
property; neither is it alone.

**`API_PUBLIC_URL` lands here, folded in from T1.** The document's `servers` entry is what Postman
reads as a collection's base URL. It keeps its development default in every environment rather
than becoming required under production, because it is read only by the document: a wrong value
misleads someone reading the docs and cannot change what the API serves. Making it required would
fail the boot for every deployment that keeps the documentation off.

**`DOCS_ENABLED` is an enum, not a free string.** `TRUST_PROXY` is a string because it also accepts
a list. This accepts exactly two values, so `Type.Enum` makes `DOCS_ENABLED=yes` fail the boot
rather than read as false -- the safe direction for a flag that decides whether the shape of the
API is published.

### Task 7

**The manual Postman walk was not performed.** Brian authorised the delete without it. What was
checked instead, against the served document:

- `servers` carries a base URL.
- `POST /v1/auth/register` and `POST /v1/auth/login` declare an `email`+`password` body and
  `security: []`.
- `POST /v1/hotels` declares a `name` body and requires both `sessionCookie` and `csrfToken`.
- `GET /v1/auth/me` returns `csrfToken`, so a client can obtain the value the header needs.
- The scheme names the header exactly: `X-CSRF-Token`.

That is everything the flow needs to be _expressible_. It is not proof that an import produces
a working collection, and the two are not the same claim.

**One thing an imported collection will not do, and the deleted one did.** The session cookie is
`httpOnly` and a client stores it automatically, but the CSRF token has to be read out of a
login response and put into a header. The generated document says the header is required and
where its value comes from; it cannot chain the two. That chaining was among the 95 script lines
R6 traded away, and it is the one place the trade is felt on every mutating request.

**References removed beyond the directory itself.** `CLAUDE.md` lost the project-map entry and
`docs/postman/` from the package-naming rule's file list. `src/openapi.ts` and `tests/app.test.ts`
each named the tool in a comment or a test title; neither is a package this system runs, so both
were reworded. Every remaining mention is in `docs/specs/`, `docs/decisions/` or this plan, which
are dated records and exempt.

### Task 8

**Half of this task landed in T7.** The project-map entry and the package-naming rule's file list
both name `docs/postman/`, and T7's own acceptance required no reference to survive the delete.
Doing them there rather than leaving a commit with a dangling reference was the smaller wrong.

**R7's inversion is recorded in the spec, not only here.** The spec is a dated record, but a
requirement that reads "a CSP MUST be configured" would misdirect the next reader, so the finding
sits under R7 the way R4's already did. Both say what was measured and when.

**Two acceptance boxes stay open.** The browser CSP check and the Postman import were each
replaced by an analysis, and an analysis is not the thing. They are marked open rather than
ticked with a caveat, because a ticked box with a footnote reads as done at a glance.
