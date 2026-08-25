# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Requires Node `24.19.0` (pinned in `.nvmrc`, run `nvm use` before anything else — `yarn install` fails on older Node 24.x because of a transitive `xo` dependency's engine requirement). Run `corepack enable` once per Node version if `yarn` isn't found after switching.

- `yarn install` — install dependencies
- `docker-compose up -d` — start Postgres (5432) and Redis (6379) locally
- `yarn dev` — run the dev server with hot reload (`tsx watch` on `src/index.ts`)
- `yarn lint` — lint with XO (config lives inline in `package.json` under the `xo` key)
- `yarn prettier` — format the whole repo with Prettier
- `yarn migrate` — generate a Drizzle migration from `src/db/schemas.ts` into `src/db/migrations` (`drizzle-kit generate`, config in `drizzle.config.json`)
- `yarn build` — type-check and compile to `dist` (`tsc` then `tsc-alias` to rewrite `@api/*` path aliases)
- `yarn start` — run the compiled production server from `dist/index.js`

There is no test suite/runner configured in this repo.

## Architecture

Fastify + DrizzleORM (Postgres) + Redis starter, written in TypeScript with the `@api/*` path alias mapped to `src/*` (declared in `tsconfig.json`, rewritten at build time by `tsc-alias`).

- **Entry point** (`src/index.ts`): builds the Fastify instance, awaits `initDb()` and `Redis.initialize()` before registering anything, registers the `middleware` plugin and `@fastify/cors`, mounts route modules under a versioned prefix (`/v1/...`), then starts listening. Routes are added here one `server.register(routes, { prefix })` call at a time.
- **Request augmentation** (`src/modules/middleware.ts` + `src/fastify.d.ts`): a `fastify-plugin`-wrapped plugin decorates the shared `db`/`Redis` singletons onto the server once via `fastify.decorate()`, then exposes them on every request via `fastify.decorateRequest(name, { getter() { return this.server.<name>; } })` — not an `onRequest` hook, since these are constants set once at boot rather than per-request-varying data. `fastify.d.ts` augments both `FastifyInstance` and `FastifyRequest` to keep `fastify.db`/`request.db` (and `redis`) type-safe — extend that file if the app gains more shared services.
- **Database** (`src/db/`): `schemas.ts` defines Drizzle pg-core tables (single source of truth for the schema); `index.ts` connects via the `postgres` client (`drizzle-orm/postgres-js`, not `pg`/`node-postgres`), builds the `drizzle()` instance (module-level mutable export `db`, typed as the exported `Database` type — `PostgresJsDatabase<typeof schema>` — import `Database` rather than writing `typeof db` in consumers), and runs pending migrations from `src/db/migrations` on every boot via `initDb()`. The `postgres()` client is created with `onnotice() {}` to suppress its default console-logged NOTICE output (e.g. idempotent "already exists" notices on every boot) — `pg` never surfaced these. Migrations are generated files — don't hand-edit them, regenerate with `yarn migrate` after changing `schemas.ts`. Every table should spread the shared `timestamps` object (`createdAt`/`updatedAt`, defined in `schemas.ts`) — `updatedAt` uses Drizzle's `$onUpdate()`, so it only auto-refreshes on updates issued through Drizzle, not raw SQL. Primary keys use the shared `id()` helper (`uuid` with `defaultRandom()`), not `serial` — chosen deliberately so record IDs aren't sequentially guessable/enumerable ahead of adding auth.
- **Redis** (`src/utils/redis.ts`): a static-method class wrapping the `redis` client (`get`/`set`/`incr`/`decr`/`del`), initialized once via `Redis.initialize()`. Keys are typed through `RedisKey`/`RedisPrefixes` (`` `${prefix}:${string|number}` | prefix ``) — add new key namespaces by extending `RedisPrefixes` rather than passing arbitrary strings.
- **Routes** (`src/routes/`): each module exports an async Fastify plugin function (`FastifyPluginAsync`/`FastifyPluginAsyncZod`, e.g. `async (fastify) => {...}`, no `done()` callback); `routes/index.ts` re-exports all of them (barrel), and `src/index.ts` registers each with its own URL prefix. A resource with real CRUD/DB logic gets its own folder, with each file named `<resource>.<kind>.ts` so they're easy to find/fuzzy-search in an editor: `rooms/rooms.schema.ts` (Zod schemas + inferred types, passed straight into each route's `schema` option via `fastify-type-provider-zod`, wired up in `src/index.ts` with `setValidatorCompiler`/`setSerializerCompiler` — `request.params`/`request.body` are typed automatically, no manual generics needed), `rooms/rooms.service.ts` (Drizzle queries, taking the db instance as a parameter rather than importing the singleton, so it stays request-scoped like everywhere else), `rooms/rooms.routes.ts` (HTTP wiring only, calling the service) — with `rooms/index.ts` re-exporting `rooms.routes.ts` (kept as plain `index.ts`, so directory-import resolution keeps `export * from './rooms'` working in the top-level barrel unchanged). Follow `rooms/` as the template for a new resource; `test.ts` (a single flat file) is fine for something with no schema/DB logic.
- **Env** (`src/utils/env.ts`): all runtime config is validated/defaulted through a single Zod schema (`DATABASE_URL`, `REDIS_URL`, `PORT`, `HOST`) and exported as the parsed `env` object — read config through `env`, not `process.env`, elsewhere in the app.
- **Logger** (`src/utils/logger.ts`): static `Logger.info/error/success(prefix, message)` wrapping `cli-color`-colored `console.log`; used for startup/init logging throughout.
- **Barrel exports**: `src/utils/index.ts` re-exports `env`, `Logger`, and `Redis` — import shared utils via `@api/utils` rather than deep paths.

## Conventions

- Linting is XO, not ESLint directly (`yarn lint` runs `xo`); repo-specific rule overrides are in the `xo` block of `package.json` (double quotes, 2-space indent, always-spaced object braces, always-parenthesized arrow args, `no-floating-promises` off). XO 4's stylistic rules (quotes/indent/curly-spacing/arrow-parens) live under the `@stylistic/*` namespace, not `@typescript-eslint/*`.
- Prettier config (`.prettierrc`) matches XO's formatting rules (double quotes, semicolons, trailing commas, 120 print width) — run `yarn prettier` rather than hand-formatting.
