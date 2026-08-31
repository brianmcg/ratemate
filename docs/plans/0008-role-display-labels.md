# Implementation Plan: role display-label map

**Spec:** `docs/specs/0008-role-display-labels.md`
**Status:** complete. Both tasks landed on `feat/role-display-labels`; checkpoint passed
2026-08-31.

## Overview

Two tasks. Task 1 adds the label lookup and the two new `en.json` keys with nothing consuming
them yet — the app renders identically to before. Task 2 wires `RoleLandingPage` to resolve and
interpolate the label, and adds the first automated test for that component.

## Architecture decisions

- **The lookup is a `Record<Role, ParseKeys>`, not a switch.** The spec's own Code style section
  already settled this: a `Record` gives a missing-key compile error for free, with no separate
  exhaustiveness check (no `default` arm to accidentally swallow a new role). Nothing to
  re-decide here.
- **`roles.ts` lands before the component change, in its own task**, even though it's a 6-line
  file with one consumer. This isolates the two things worth verifying separately: the type
  machinery (does an incomplete `Record` actually fail to compile?) and the runtime behavior
  (does the resolved label actually render?). Task 1's acceptance criteria cover the former,
  Task 2's the latter — if Task 2 broke, Task 1's own passing build already ruled out the lookup
  itself as the cause.

## Dependency graph

```text
T1 roles.ts + en.json labels ─── independent, ship first, zero behavior change
        │
        └── T2 RoleLandingPage wiring + test
                    │
                    └── Checkpoint: verify success criteria 1-4
```

---

## Task 1: `roles.ts` lookup and `en.json` labels — DONE

**Description:** Add `apps/web/src/i18n/roles.ts` exporting `roleLabelKey`, and the
`common.roles.admin`/`common.roles.user` keys in `en.json`, per the spec's Resource file and Code
style sections. No component imports `roleLabelKey` yet, so the app is unchanged at runtime.

**Acceptance criteria:**

- [x] `apps/web/src/i18n/locales/en.json` has `common.roles.admin: "Administrator"` and
      `common.roles.user: "User"`.
- [x] `apps/web/src/i18n/roles.ts` exports `roleLabelKey: Record<Role, ParseKeys>` mapping
      `admin`/`user` to those two keys, importing `Role` from `@/lib/auth-context`.
- [x] Deleting one arm of `roleLabelKey` (scratch edit, reverted before committing) produces a
      real `tsc` error — confirms success criterion 3 before Task 2 depends on it.

**Verification:**

- [x] `pnpm --filter web run build`, `lint`, `format:check`, `test` all pass.
- [x] Manual: app renders identically to before this task (nothing consumes `roleLabelKey` yet).

**Dependencies:** None.

**Files:** `apps/web/src/i18n/locales/en.json`, `apps/web/src/i18n/roles.ts` (new)

**Scope:** XS

---

## Task 2: Wire `RoleLandingPage` and add its first test — DONE

**Description:** `RoleLandingPage` regains `useTranslation()` (dropped in `0007-i18n.md`'s Task
4) to resolve `roleLabelKey[auth.session.role]` to a plain string before passing it into
`<Translate i18nKey="roleLanding.signedInAs" values={{ email, role }} />`, per the spec's Code
style section. Add a new `tests/components/RoleLandingPage.test.tsx` covering both roles.

**Deviations:**

- The plan's manual-verification bullet ("log in as each role, or hit `/dashboard`/`/admin` with
  a stubbed session") was satisfied by the new automated test instead of a separate live-browser
  pass: it renders `RoleLandingPage` under a real `AuthProvider`/`i18n` runtime with an MSW-mocked
  `/auth/me` response per role — the same stubbed-session check the plan described, just
  under Vitest/RTL/jsdom rather than a browser. No separate Playwright/manual step was run.

**Acceptance criteria:**

- [x] `RoleLandingPage.tsx` imports `useTranslation` and `roleLabelKey`; the `role` value passed
      to `<Translate>` is `t(roleLabelKey[auth.session.role])`, not the raw session value.
- [x] `common.logOut` and the outer `roleLanding.signedInAs` render still go through
      `<Translate>` — only the role-label resolution uses `t()` directly.
- [x] New test file renders `RoleLandingPage` with an `'admin'` session and asserts the
      "Administrator" label appears, and again with a `'user'` session asserting "User".

**Verification:**

- [x] `pnpm --filter web run build`, `lint`, `format:check`, `test` all pass, including the two
      new cases (5 tests total, up from 3).
- [x] `git grep -n '"Administrator"\|"User"'` under `apps/web/src` turns up nothing outside
      `src/i18n/locales/en.json`.
- [x] Manual verification — see Deviations above.

**Dependencies:** T1.

**Files:** `apps/web/src/components/RoleLandingPage.tsx`,
`apps/web/tests/components/RoleLandingPage.test.tsx` (new)

**Scope:** S

---

## Checkpoint — complete

- [x] All web gates pass (`build`, `lint`, `format:check`, `test`).
- [x] All four of the spec's success criteria hold.
- [ ] Review before merging.

## Risks and mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| `t()` called on a key that itself needs interpolation (none of `common.roles.*` do today) silently returns unresolved `{{}}` placeholders | Low | Both new keys are plain strings with no interpolation; Task 2's test would catch a literal `{{}}` in the rendered text. Did not occur. |
| A future role added to `packages/schemas`' `ROLES` ships without updating `roleLabelKey`, and nobody notices until the type error surfaces | Low | That type error is exactly the point of the `Record` over `Role` — `pnpm run build`/`typecheck` fails immediately, before merge, not silently at runtime. Verified directly in Task 1. |

## Open questions

None blocking. Carried from the spec: exact label wording ("Administrator" vs. "Admin") is a
placeholder pending product/design input.
