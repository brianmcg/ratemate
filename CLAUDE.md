# CLAUDE.md

pnpm + Turborepo monorepo. `apps/api` (Fastify + DrizzleORM + Redis) and `apps/web` (React), plus `packages/schemas` (TypeBox schemas shared between them). Each app has its own `CLAUDE.md` for package-specific rules — this file covers only what's shared across the workspace.

Node `24.19.0` and pnpm `11.24.0` are pinned (`.nvmrc`, root `package.json`'s `packageManager`). Run `nvm use` before anything else. Run `corepack enable` once per Node version if `pnpm` isn't found.

## When weighing a design decision

- **How the code works now is not an argument.** This is a from-scratch build: there are no deployed users and nothing to stay compatible with. Current behaviour, the current import graph, what is wired to what, and what any `CLAUDE.md` already says are all records of decisions already made. Any of them MAY be the defect.
- A design question MUST be answered from what the design requires. Where current behaviour disagrees with that answer, the disagreement is a finding to report — never evidence that the question does not matter.
- These are not reasons, and MUST NOT form any part of one: "nothing uses that path yet", "the risk is theoretical", "at this scale it doesn't matter", "nobody would send that", "it already works with what we have".
- An absent dependency, a version or a setting MUST NOT rule a design in or out. Each changes in seconds. Verifying that something compiles tells you _how_ to build it — a failure means find the right expression or raise the version, not abandon the design.
- Cost remains a legitimate input. "This is a large diff" is a fact about effort. "Nothing exercises it today" is not.

## Workspace layout

- `pnpm-workspace.yaml` — declares `apps/*` and `packages/*` as workspace packages. This, not a `workspaces` field in `package.json`, is what pnpm reads.
- `turbo.json` — the task graph: `build`, `dev`, `lint`, `typecheck`, `format:check`, `prettier`, `test`. Running one from the root runs it in every package that declares a matching script in its own `package.json`; a package without that script is skipped, not failed. `build`'s `dependsOn: ["^build"]` means a package's own dependencies (e.g. `packages/schemas`, which `apps/api` and `apps/web` both depend on) build first.
- `apps/api`, `apps/web` — one app each. A new app is a new directory under `apps/`; pnpm and turbo pick it up with no other registration.
- `packages/schemas` — TypeBox schemas and their `Static<>`-derived types, plus the odd plain rule both sides must agree on (`src/email.ts`), genuinely shared between `apps/api` and `apps/web` rather than duplicated or generated from one into the other. It's consumed as compiled output (`dist/`, built with its own `pnpm run build`), not raw source — see its own note in `apps/web/CLAUDE.md`'s "When calling the API" for why.
- Root `package.json` carries no application code — only workspace-wide devDependencies (`turbo`) and the scripts that invoke it.
- `docs/` — specs and plans. A spec or plan MAY scope to one app or span `apps/api` and `apps/web`; either way it lives here, not under the app it happens to touch.

## Specs and plans

- `docs/specs/` — one spec per phase of work. A new spec MUST be `NNNN-name.md`, numbered in order. It MUST open with a `**Status:**` line, and that line MUST be corrected when the work lands. A spec left reading `draft, awaiting review` after it shipped tells a reader the opposite of the truth.
- A spec MUST be implemented on its own branch, `feat/<name>`, branched from the commit that added it. The spec and its plan land on `main`; the implementation stays on the branch until reviewed. Implementing a spec directly on `main` leaves no diff to review.
- `tasks/plan.md` — the active plan, when there is one. Tooling expects that exact path, so it MUST NOT be renamed. On completion it MUST move to `docs/plans/NNNN-name.md`, numbered to match its spec.
- `docs/plans/` — completed plans, numbered to match their spec.

## Files not worth reading in full

- `pnpm-lock.yaml` — regenerated from the `package.json`s; read it only when debugging a dependency-resolution conflict, not for a general sense of what's installed.
- `apps/api/src/db/migrations/meta/*.json` — Drizzle's own snapshot state for `db:generate`'s diffing. Read `src/db/schema/` instead to understand the schema.
- `apps/web/src/assets/`, `apps/web/public/` — binary/vector assets (SVGs etc.), no code-relevant content.
- `.turbo/` — Turborepo's local build cache; already excluded from git and so already out of reach by default.

## Commands

Run from the repo root; each fans out through `turbo` to every package that has the script:

| Command             | What it does                           |
| ------------------- | -------------------------------------- |
| `pnpm install`      | Install dependencies for every package |
| `pnpm dev`          | Start every app's dev server           |
| `pnpm build`        | Build every app                        |
| `pnpm lint`         | Lint every app                         |
| `pnpm typecheck`    | Typecheck every app                    |
| `pnpm format:check` | Check formatting, without writing      |
| `pnpm prettier`     | Format every app, writing              |
| `pnpm test`         | Run every app's test suite             |

Scope to one package with `--filter`: `pnpm --filter api run test`. Or `cd` into the package and run its scripts directly — each package's own `CLAUDE.md` documents its commands that way.

## When adding a dependency

- A dependency used by one app goes in that app's `package.json` (`pnpm --filter api add X`). Only a tool the whole workspace needs — `turbo` itself — belongs at the root, added with `pnpm add -w X`.
- `workspace:*` refers to another package in this monorepo, not the registry — `"schemas": "workspace:*"` in `apps/api`'s and `apps/web`'s `package.json` is what makes `packages/schemas` an internal package rather than a registry lookup. Add a new one under `packages/` (it's picked up automatically via `pnpm-workspace.yaml`'s `packages/*` glob) only when code is actually shared between `apps/api` and `apps/web` — `packages/schemas` exists because `Session`/`Role` genuinely are, as is the email rule the routes, the seed script and the forms each have to apply identically.
- A dependency both apps install independently — currently `typescript` and `typebox` — MUST use pnpm's `catalog:` protocol rather than two hand-kept semver ranges: one entry in `pnpm-workspace.yaml`'s `catalog`, referenced as `"typescript": "catalog:"` in each package's `package.json`. Two ranges that merely resolve to the same version today (`^6.0.3` and `~6.0.2` both landing on `6.0.3`) can still drift apart on a later `pnpm update`; a catalog entry cannot.

## When changing CI

- `.github/workflows/ci.yml` sets up pnpm and Node with `pnpm/setup`, which reads pnpm from `packageManager` and Node from `devEngines.runtime` — it does **not** read `.nvmrc`. `devEngines.runtime.version` in the root `package.json` MUST be kept equal to `.nvmrc` by hand; nothing enforces the two agreeing.
- Each step runs the workspace-wide `pnpm run <script>`, which is `turbo run <script>` under the hood — a new gate needs the script in the relevant package(s) and stays covered with no workflow change, unless it needs its own step ordering.
