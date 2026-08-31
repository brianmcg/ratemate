# ratemate

A pnpm/turbo monorepo: a Fastify + DrizzleORM (Postgres) + Redis API, and a React frontend.

## Workspace layout

- `apps/api` — the API. See `apps/api/README.md` and `apps/api/CLAUDE.md`.
- `apps/web` — the frontend. See `apps/web/README.md` and `apps/web/CLAUDE.md`.

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/)
- [Node.js](https://nodejs.org/en/download/), pinned to `.nvmrc` — run `nvm use` before anything else
- [pnpm](https://pnpm.io/installation) via Corepack — run `corepack enable` once per Node version if `pnpm` isn't found

## Getting started

1. Clone the repo
2. Run `pnpm install`
3. Run `pnpm dev` to start every app's dev server, or `pnpm --filter api run dev` / `pnpm --filter web run dev` for one

## Commands

Each runs the same script across every package that declares it, via `turbo`:

| Command             | What it does                      |
| ------------------- | --------------------------------- |
| `pnpm dev`          | Start every app's dev server      |
| `pnpm build`        | Build every app                   |
| `pnpm lint`         | Lint every app                    |
| `pnpm typecheck`    | Typecheck every app               |
| `pnpm format:check` | Check formatting, without writing |
| `pnpm test`         | Run every app's test suite        |

Scope any of these to one package with `--filter`, e.g. `pnpm --filter api run test`.

## Deployment

Production deploys on every push to `main` that passes CI — see
`docs/specs/0012-deployment.md` for the architecture, the one-time external
setup, and the deploy workflow.
