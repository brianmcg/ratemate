// Statically imported, unlike helmet and cors: its type augmentation reaches
// the program only through a real import.
import cookie from '@fastify/cookie';
import fastify from 'fastify';
import { ajvOptions, createSchemaController } from './schema-compilers.js';
import { dbPlugin } from '@api/db/index.js';
import {
  authRoutes,
  docsPlugin,
  healthRoutes,
  hotelRoutes,
  userRoutes,
} from '@api/routes/index.js';
import {
  env,
  errorHandler,
  errorResponseSchema,
  logger,
  notFoundHandler,
  rateLimitPlugin,
  redisPlugin,
} from '@api/utils/index.js';

const API_VERSION = 'v1';

// MUST NOT listen, install signal handlers, or run anything on import;
// src/index.ts owns that. Tests build and close an instance without a port.
export const buildApp = async () => {
  const server = fastify({
    bodyLimit: 1_000_000,
    trustProxy: env.TRUST_PROXY,
    // Not `logger: true`: the migration script runs outside Fastify and shares this instance.
    loggerInstance: logger,
    // Both fail open, so a route that stops enforcing keeps answering 200.
    // See src/schema-compilers.ts.
    ajv: ajvOptions,
    schemaController: createSchemaController(),
  });

  // Set on the root instance, so route plugins inherit both.
  server.setErrorHandler(errorHandler);
  server.setNotFoundHandler(notFoundHandler);

  await server.register(dbPlugin);
  await server.register(redisPlugin);

  // Signs the session cookie. MUST precede any route that authenticates.
  await server.register(cookie, {
    secret: env.COOKIE_SECRET,
  });

  await server.register(import('@fastify/helmet'));
  await server.register(import('@fastify/cors'), {
    maxAge: 600,
    origin: env.CORS_ORIGINS,
    credentials: true,
    // The plugin's own default is 'GET,HEAD,POST' — every mutating verb this
    // API answers with (PATCH, DELETE, and PUT for symmetry) MUST be listed
    // explicitly, or a cross-origin PATCH/DELETE never reaches the server at
    // all: the browser blocks it after a preflight that omits the method.
    methods: ['GET', 'HEAD', 'POST', 'PATCH', 'PUT', 'DELETE'],
  });

  // MUST precede every route plugin: a route resolves Type.Ref against the
  // schemas registered when it was registered, not when it is served.
  server.addSchema(errorResponseSchema);

  // MUST precede every route plugin: the generator inside collects a route as
  // that route registers. MUST follow helmet, so its UI carries the same policy.
  await server.register(docsPlugin, { enabled: env.DOCS_ENABLED });

  // MUST follow redisPlugin, whose client it counts in, and docsPlugin: it
  // attaches only to routes registered after it, which is what exempts the docs.
  await server.register(rateLimitPlugin);

  // Outside the version prefix, so a prober's URL survives a /v2.
  await server.register(healthRoutes, {
    prefix: '/health',
  });

  await server.register(authRoutes, {
    prefix: `/${API_VERSION}/auth`,
  });

  await server.register(hotelRoutes, {
    prefix: `/${API_VERSION}/hotels`,
  });

  await server.register(userRoutes, {
    prefix: `/${API_VERSION}/users`,
  });

  return server;
};

export type AppInstance = Awaited<ReturnType<typeof buildApp>>;
