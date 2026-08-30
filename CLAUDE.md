# CLAUDE.md

pnpm + Turborepo monorepo. `apps/api` (Fastify + DrizzleORM + Redis) and `apps/web` (React). Each has its own `CLAUDE.md` for package-specific rules — this file covers only what's shared across the workspace.

Node `24.19.0` and pnpm `11.24.0` are pinned (`.nvmrc`, root `package.json`'s `packageManager`). Run `nvm use` before anything else. Run `corepack enable` once per Node version if `pnpm` isn't found.

## Workspace layout

- `pnpm-workspace.yaml` — declares `apps/*` as workspace packages. This, not a `workspaces` field in `package.json`, is what pnpm reads.
- `turbo.json` — the task graph: `build`, `dev`, `lint`, `typecheck`, `format:check`, `test`. Running one from the root runs it in every package that declares a matching script in its own `package.json`; a package without that script is skipped, not failed.
- `apps/api`, `apps/web` — one app each. A new app is a new directory under `apps/`; pnpm and turbo pick it up with no other registration.
- Root `package.json` carries no application code — only workspace-wide devDependencies (`turbo`) and the scripts that invoke it.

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
| `pnpm test`         | Run every app's test suite             |

Scope to one package with `--filter`: `pnpm --filter api run test`. Or `cd` into the package and run its scripts directly — each package's own `CLAUDE.md` documents its commands that way.

## When adding a dependency

- A dependency used by one app goes in that app's `package.json` (`pnpm --filter api add X`). Only a tool the whole workspace needs — `turbo` itself — belongs at the root, added with `pnpm add -w X`.
- `workspace:*` refers to another package in this monorepo, not the registry. There are no internal packages yet; introduce one under `packages/` and add it to `pnpm-workspace.yaml`'s `packages` list only when code is actually shared between `apps/api` and `apps/web`.

## When changing CI

- `.github/workflows/ci.yml` sets up pnpm and Node with `pnpm/setup`, which reads pnpm from `packageManager` and Node from `devEngines.runtime` — it does **not** read `.nvmrc`. `devEngines.runtime.version` in the root `package.json` MUST be kept equal to `.nvmrc` by hand; nothing enforces the two agreeing.
- Each step runs the workspace-wide `pnpm run <script>`, which is `turbo run <script>` under the hood — a new gate needs the script in the relevant package(s) and stays covered with no workflow change, unless it needs its own step ordering.
