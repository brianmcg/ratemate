# Plan: required user `name`

Spec: `docs/specs/0009-user-name.md`. Branch: `feat/user-name`.

Tasks are ordered by dependency: schema → migration → registration path → admin listing → seed →
docs, with lint/typecheck/test as the checkpoint after each.

## Task 1: add the `name` column to the Drizzle schema

- Edit `apps/api/src/db/schema/users.ts`: add `name: varchar('name', { length: 256 }).notNull()`
  between `email` and `passwordHash`.
- No check constraint (matches `hotels.name`'s precedent — the spec's Code style section covers
  why `users.role`'s `check(...)` doesn't apply here).
- **Acceptance:** `pnpm --filter api run typecheck` passes. `User` type (`$inferSelect`) includes
  `name: string`.

## Task 2: generate and apply the migration

- Run `pnpm --filter api run db:generate` — do not hand-write the SQL.
- Run `pnpm --filter api run db:migrate` against the dev database.
- **Acceptance:** a new `0009_*.sql` file exists under `apps/api/src/db/migrations/`; the
  generated `ALTER TABLE` adds `name` as `NOT NULL`. (This will fail against a non-empty `users`
  table with no default — expected in dev/test where the table is empty; if it isn't, that's a
  signal to stop and ask, not to add a default.)

## Task 3: thread `name` through registration

- Edit `apps/api/src/routes/auth/auth.schema.ts`: add `name: Type.String({ minLength: 1, maxLength: 256, pattern: String.raw`\S` })`
  to `registerBodySchema`, between `email` and `password`.
- Edit `apps/api/src/routes/auth/auth.service.ts`: `registerUser` inserts `name: body.name.trim()`.
- **Acceptance:** `pnpm --filter api run typecheck` passes.

## Task 4: registration tests

- Extend `apps/api/tests/routes/auth/auth.test.ts`:
  - 400 when `name` is omitted.
  - 400 when `name` is blank (`''`) or whitespace-only (`'   '`).
  - A successful registration with `name: '  Bob  '` persists/returns `'Bob'` (trimmed).
- **Acceptance:** `pnpm --filter api run test` passes, including the new cases; a case temporarily
  reverted (e.g. removing the `.trim()`) makes the trimmed-name assertion fail, confirming the
  test actually exercises the behavior.

## Task 5: surface `name` on the admin account listing

- Edit `apps/api/src/routes/users/users.schema.ts`: add `name` to `accountSchema` (as
  `Type.String()`, alongside `email`), `AccountSummary`, and `toAccountResponse`.
- **Acceptance:** `pnpm --filter api run typecheck` passes.

## Task 6: admin listing test

- Extend `apps/api/tests/routes/users/users.test.ts`: assert `GET /v1/users` items include `name`
  matching the registered value.
- **Acceptance:** `pnpm --filter api run test` passes.

## Task 7: seed the admin's name

- Edit `apps/api/src/db/seed.ts`: `seedAdmin`'s insert gains `name: 'Admin'`.
- Extend whatever currently covers `seedAdmin` (check for `tests/db/seed.test.ts` first; if none
  exists, this task is schema-level only and doesn't need a new test file for a one-pass script).
- **Acceptance:** re-running `pnpm --filter api run db:seed` against a fresh dev DB creates an
  admin with `name === 'Admin'`.

## Task 8: update `apps/api/CLAUDE.md`

- "When handling text a user typed" — replace "`hotels.name` is the only free-text field in the
  API" with a version naming both `hotels.name` and `users.name`.
- Re-read the three sentences that follow it (about `format: 'email'`, raw storage, and the
  admin-listing rendering risk) and confirm they still read correctly with `name` added — adjust
  wording only if now inaccurate, not just for reflow.
- **Acceptance:** the section accurately describes two free-text fields; no unrelated wording
  changed.

## Checkpoint: full gate

- `pnpm --filter api run {lint,typecheck,format:check,test,build}` all pass.
- Manual sanity check: `curl`/`app.inject()`-style register call missing `name` returns 400 with a
  message naming the rule, not the key (per the project's error-message convention).

## Task 9: move this plan

- On completion, move this file to `docs/plans/0009-user-name.md` and update
  `docs/specs/0009-user-name.md`'s Status line to `implemented; landed on \`feat/user-name\`
  <date>. Its plan is archived under \`docs/plans/\`.` — matching `0008`'s pattern.
