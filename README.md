# fastify-drizzle-quick-start

Quick start for Fastify, TypeScript, XO, Prettier and DrizzleORM

## Quick Start

### Comes equipped with

- Dockerfile including postgres and redis
- TypeScript
- XO
- Prettier
- DrizzleORM
- Fastify
- TypeBox
- OpenAPI documentation, generated from the route schemas

### Prerequisites

- [Docker](https://docs.docker.com/get-docker/)
- [Yarn](https://yarnpkg.com/getting-started/install)
- [NodeJS](https://nodejs.org/en/download/)

### Getting Started

1. Clone the repo
2. Run `yarn install`
3. Run `docker-compose up -d` (-d to detach from the terminal)
4. Run `yarn dev` to start the dev server
5. Open <http://127.0.0.1:8080/docs> to read the API
6. Make your changes
7. Run `yarn lint` to lint your code
8. Run `yarn build` to build the project
9. Run `yarn start` to start the production server

### The API documentation

`/docs` serves Swagger UI, and `/docs/json` the OpenAPI document behind it. Both
are generated from the schemas the routes already declare, so a route is
documented the moment it is written and no second copy can drift.

`DOCS_ENABLED` gates them. It defaults to on outside production and off under
it, because the document publishes every path, parameter and error code. Off
means the routes are never registered, so `/docs` is a 404 rather than a 403.
