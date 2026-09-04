# Spec: role display-label map

**Status:** implemented 2026-08-31, **withdrawn by `0020-json-api.md`** 2026-09-04. The label map,
its two `en.json` strings and the exhaustiveness check are gone; the users table and the role picker
show the stored `admin`/`user` value.

Two things this spec was written against had changed by then. Its own site — `RoleLandingPage`'s
"Signed in as {{email}} ({{role}})" — no longer exists, so the only labels left were on the
operator's admin screens. And the labels that shipped were "Admin" and "User", not the
"Administrator" the objective below promised, so what they bought over the raw value was
capitalisation.

What withdrew them was the users search: matching a translated label against a stored token is a
bug that appears in the second locale, and showing the stored value removes it rather than working
around it. The cost is real and recorded here — a third role now needs no label, so nothing fails to
compile when one is added, and roles read in wire format on those two screens. Reintroducing labels
means reintroducing client-side resolution in the search; they are a pair.

Its plan is archived under `docs/plans/`.
**Source:** follow-up requested in chat, 2026-08-31 — flagged as a non-blocking future item in
`docs/specs/0007-i18n.md`'s Open Questions.
**Conventions:** `CLAUDE.md` (root and `apps/web/`) governs. This spec adds to it and MUST NOT
contradict it.

## Objective

`RoleLandingPage`'s `roleLanding.signedInAs` string ("Signed in as {{email}} ({{role}})")
interpolates `auth.session.role` — the raw `'admin'` / `'user'` value from `packages/schemas`'
`roleSchema` — straight into user-facing text. `0007-i18n.md` deliberately left this alone: it
was a pure string-migration pass, and translating a value with no display-label design yet would
have been speculative.

This spec adds that design: a `Role` → translated display-label map, so the label is real UI
copy sourced from `en.json` like every other string, rather than a wire-format enum value leaking
into the page.

**Success looks like:** `RoleLandingPage` renders "Signed in as bob@example.com (Administrator)"
/ "(User)" instead of the raw enum value, and adding a third role to
`packages/schemas`' `ROLES` without updating the label map is a compile error, not a silent
blank or a fallback to the raw value.

## Scope

In: a `Role` → `ParseKeys` lookup exhaustive over `packages/schemas`' `Role` type, two new label
strings in `en.json`, and wiring that lookup into `roleLanding.signedInAs`'s `role` interpolation.

Out: any locale beyond English, a role badge/tag UI element, any other role-related copy, and any
change to `packages/schemas` or `apps/api` — the role values themselves (`'admin'`, `'user'`)
are unchanged; only their on-screen label changes.

## Tech stack

None new. Same `i18next` / `react-i18next` `0007-i18n.md` already wired up.

## Commands

No new gates. From the repo root: `pnpm --filter web run {dev,build,lint,typecheck,format:check,test}`.

## Project structure

```text
apps/web/src/i18n/roles.ts                   NEW      Record<Role, ParseKeys> label lookup
apps/web/src/i18n/locales/en.json            CHANGED  add common.roles.admin / common.roles.user
apps/web/src/components/RoleLandingPage.tsx  CHANGED  resolve the label via t() before interpolating
```

## Resource file

Add a `roles` group under `common` (a role label isn't specific to the landing page — it's
generic UI copy, same category as `common.logOut`):

```json
{
  "common": {
    "loading": "Loading…",
    "logOut": "Log out",
    "roles": {
      "admin": "Administrator",
      "user": "User"
    }
  }
}
```

## Code style: an exhaustive `Record<Role, ParseKeys>`

```ts
// src/i18n/roles.ts
import type { ParseKeys } from "i18next";
import type { Role } from "@/lib/auth-context";

// A Record over Role, not a switch: TypeScript already rejects a missing key or an
// extra one, so ROLES gaining a third value is a compile error here with no separate
// exhaustiveness check needed.
const roleLabelKey: Record<Role, ParseKeys> = {
  admin: "common.roles.admin",
  user: "common.roles.user",
};

export { roleLabelKey };
```

`RoleLandingPage` needs the _resolved_ label as a plain string to interpolate into
`roleLanding.signedInAs`, not a second `<Translate>` node — i18next's `t()` doesn't recurse into
another translation key found inside an interpolated value. That means this file goes back to
calling `useTranslation()` directly (it dropped it in `0007-i18n.md`'s Task 4, since until now it
only ever rendered JSX text):

```tsx
// src/components/RoleLandingPage.tsx
import { useTranslation } from "react-i18next";
import { roleLabelKey } from "@/i18n/roles";

function RoleLandingPage({ title }: RoleLandingPageProps) {
  const { t } = useTranslation();
  const auth = useAuth();
  // ...
  <Translate
    i18nKey="roleLanding.signedInAs"
    values={{
      email: auth.session.email,
      role: t(roleLabelKey[auth.session.role]),
    }}
  />;
}
```

`<Translate>` stays for the outer `signedInAs` render and for `common.logOut` — only the
role-label resolution needs a plain `t()` call, same reasoning `0007-i18n.md`'s Code style
section already applies to `LoginPage`'s zod schema.

## Testing strategy

`RoleLandingPage` has no dedicated test today (`0007-i18n.md`'s Task 3 note: no automated
coverage of its own, verified instead by the full build/lint/test gate and a manual pass). This
spec adds the first one: a Vitest + RTL test rendering `RoleLandingPage` with an `'admin'`
session and asserting `getByText('Signed in as ... (Administrator)')`, and the same for
`'user'` → `(User)`. Two cases is exhaustive over the current `Role` union, so this test also
becomes the regression check if a role is ever added without a label.

## Boundaries

**Always:** keep `roleLabelKey` exhaustive over `Role` (a `Record`, not a switch with a
`default` — a `default` would silently swallow a missing case); resolve the label through
`t()`, never hardcode "Administrator"/"User" outside `en.json`.

**Ask first:** any UI beyond swapping the interpolated text (a badge, an icon, a color) —
that's a design decision, not a translation one.

**Never:** rename or reorder `packages/schemas`' `ROLES`; add a role value or change
`apps/api`'s role handling — this spec only changes how an existing role renders.

## Success criteria

1. `pnpm --filter web run lint`, `typecheck`, `format:check`, `build`, and `test` all pass.
2. `RoleLandingPage` renders "Administrator" for an `'admin'` session and "User" for a `'user'`
   session, verified by the new test in Testing strategy.
3. Deleting one arm of `roleLabelKey` (a scratch edit, reverted before committing) produces a
   real `tsc` error, confirming the exhaustiveness guarantee holds.
4. `git grep` for `"Administrator"` and the literal `"User"` label outside
   `apps/web/src/i18n/locales/en.json` and test files turns up nothing.

## Open questions

None blocking. The exact label wording ("Administrator" vs. "Admin") is a placeholder choice —
flag for product/design review if a specific term is preferred before this ships.
