// Statically imported, unlike helmet and cors: this one's type augmentation
// (request.cookies, unsignCookie, reply.setCookie) only reaches the program
// through a real import.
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

// This builder MUST NOT listen, install signal handlers, or run anything on
// import; src/index.ts owns that. Tests depend on it to build and close an
// instance without binding a port.
//
// Registrations MUST be awaited, so a plugin that fails to load rejects at the
// line that registered it rather than out of listen().
export const buildApp = async () => {
  const server = fastify({
    bodyLimit: 1_000_000,
    trustProxy: env.TRUST_PROXY,
    // Not `logger: true`: the migration script runs outside Fastify and shares
    // this instance.
    loggerInstance: logger,
    // An unknown key MUST be refused rather than stripped, and a JSON body MUST
    // NOT be coerced. Both fail open, and both are guarded by
    // tests/app.test.ts. See src/schema-compilers.ts.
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

  // Helmet's defaults. Adding API docs will need a CSP: the default blocks
  // Swagger UI's inline styles and scripts.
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

  // A documentation page issues several requests to render, and reading the
  // documentation MUST NOT spend a caller's allowance.
  server.addHook('onRoute', (route) => {
    if (route.url.startsWith(DOCS_PREFIX)) {
      route.config = { ...route.config, rateLimit: false };
    }
  });

  // Helmet's own policy is left alone. The UI loads its scripts and styles from
  // same-origin files, which `default-src 'self'` already allows, so relaxing
  // the policy here would widen it for nothing. tests/app.test.ts pins that.
  await server.register(import('@fastify/swagger-ui'), { routePrefix: DOCS_PREFIX });

  // Outside the version prefix: operational surface, so a prober's URL survives
  // a /v2.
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
