// Statically imported, unlike helmet and cors: this one's type augmentation
// (request.cookies, unsignCookie, reply.setCookie) only reaches the program
// through a real import.
import cookie from '@fastify/cookie';
import fastify from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { dbPlugin } from '@api/db/index.js';
import { tenantScoped } from '@api/routes/scope.js';
import {
  adminRoutes,
  authRoutes,
  healthRoutes,
  ownHotelRoutes,
  roomRoutes,
} from '@api/routes/index.js';
import {
  authPlugin,
  env,
  errorHandler,
  logger,
  notFoundHandler,
  rateLimitPlugin,
  redisPlugin,
} from '@api/utils/index.js';

const API_VERSION = 'v1';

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
  });

  server.setValidatorCompiler(validatorCompiler);
  server.setSerializerCompiler(serializerCompiler);

  // Set on the root instance, so route plugins inherit both.
  server.setErrorHandler(errorHandler);
  server.setNotFoundHandler(notFoundHandler);

  await server.register(dbPlugin);
  await server.register(redisPlugin);
  // MUST follow redisPlugin, whose client it counts in.
  await server.register(rateLimitPlugin);

  // Decorates request.user and request.hotelId. No route is attached to the
  // preHandlers yet.
  await server.register(authPlugin);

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

  // Outside the version prefix: operational surface, so a prober's URL survives
  // a /v2.
  await server.register(healthRoutes, {
    prefix: '/health',
  });

  await server.register(authRoutes, {
    prefix: `/${API_VERSION}/auth`,
  });

  await server.register(ownHotelRoutes, {
    prefix: `/${API_VERSION}/hotel`,
  });

  await server.register(adminRoutes, {
    prefix: `/${API_VERSION}/admin`,
  });

  await server.register(tenantScoped(roomRoutes), {
    prefix: `/${API_VERSION}/rooms`,
  });

  return server;
};

export type AppInstance = Awaited<ReturnType<typeof buildApp>>;
