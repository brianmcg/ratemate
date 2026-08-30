# api

Quick start for Fastify, TypeScript, oxlint, Prettier and DrizzleORM.

This package lives in a pnpm/turbo workspace — see the repo root `README.md` for
installing dependencies and the shared prerequisites. The steps below assume
you've already run `pnpm install` from the repo root.

## Comes equipped with

- Dockerfile including postgres and redis
- TypeScript
- oxlint
- Prettier
- DrizzleORM
- Fastify
- TypeBox
- OpenAPI documentation, generated from the route schemas

## Getting started

1. From this directory, run `docker compose up -d` (-d to detach from the terminal)
2. Run `pnpm run dev` to start the dev server
3. Open <http://127.0.0.1:8080/docs> to read the API
4. Make your changes
5. Run `pnpm run lint` to lint your code
6. Run `pnpm run build` to build the project
7. Run `pnpm run start` to start the production server

## The API documentation

`/docs` serves Swagger UI, and `/docs/json` the OpenAPI document behind it. Both
are generated from the schemas the routes already declare, so a route is
documented the moment it is written and no second copy can drift.

`DOCS_ENABLED` gates them. It defaults to on outside production and off under
it, because the document publishes every path, parameter and error code. Off
means the routes are never registered, so `/docs` is a 404 rather than a 403.
