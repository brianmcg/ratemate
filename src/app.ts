// Statically imported, unlike helmet and cors: its type augmentation reaches
// the program only through a real import.
import cookie from '@fastify/cookie';
import fastify from 'fastify';
import { openapiOptions } from './openapi.js';
import { ajvOptions, createSchemaController } from './schema-compilers.js';
import { dbPlugin } from '@api/db/index.js';
import { authRoutes, healthRoutes, hotelRoutes, userRoutes } from '@api/routes/index.js';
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
const DOCS_PREFIX = '/docs';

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
  // MUST follow redisPlugin, whose client it counts in.
  await server.register(rateLimitPlugin);

  // Signs the session cookie. MUST precede any route that authenticates.
  await server.register(cookie, {
    secret: env.COOKIE_SECRET,
  });

  await server.register(import('@fastify/helmet'));
  await server.register(import('@fastify/cors'), {
    maxAge: 600,
    origin: env.CORS_ORIGINS,
    credentials: true,
  });

  // MUST precede every route plugin: a route resolves Type.Ref against the
  // schemas registered when it was registered, not when it is served.
  server.addSchema(errorResponseSchema);

  // MUST precede every route plugin: the generator collects a route as it is
  // registered, and sees nothing registered before it.
  await server.register(import('@fastify/swagger'), openapiOptions);

  // A documentation page issues several requests to render, and reading it MUST
  // NOT spend a caller's allowance.
  server.addHook('onRoute', (route) => {
    if (route.url.startsWith(DOCS_PREFIX)) {
      route.config = { ...route.config, rateLimit: false };
    }
  });

  // The UI loads same-origin files, which `default-src 'self'` already allows,
  // so relaxing helmet's policy here would widen it for nothing.
  await server.register(import('@fastify/swagger-ui'), { routePrefix: DOCS_PREFIX });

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
