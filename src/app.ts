import fastify from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { dbPlugin } from '@api/db/index.js';
import { healthRoutes, roomRoutes } from '@api/routes/index.js';
import {
  env,
  errorHandler,
  logger,
  notFoundHandler,
  rateLimitPlugin,
  redisPlugin,
} from '@api/utils/index.js';

const API_VERSION = 'v1';

// Builds the server without starting it. Nothing here listens, installs a
// signal handler, or runs on import, so a test can build an instance, drive it
// through server.inject() and close it again without binding a port or
// racing another test for one. src/index.ts owns starting it.
//
// Registrations are awaited rather than left floating: in an async builder a
// plugin that fails to load then rejects at the line that registered it,
// instead of surfacing later out of listen() with nothing to say which one it
// was. It also means this file needs no @typescript-eslint/no-floating-promises
// exemption, which was previously switched off for the whole repo to cover
// exactly these calls.
//
// The return type is inferred rather than annotated as FastifyInstance:
// passing loggerInstance parameterises the instance with pino's Logger, so the
// bare FastifyInstance does not describe it and spelling the generics out adds
// nothing a caller needs. Import `AppInstance` below to name it.
export const buildApp = async () => {
  const server = fastify({
    bodyLimit: 1_000_000,
    trustProxy: env.TRUST_PROXY,
    // The shared instance rather than `logger: true`, so the migration script
    // outside Fastify logs through the same configuration. Every request gets
    // a `request.log` child tagged with its reqId.
    loggerInstance: logger,
  });

  server.setValidatorCompiler(validatorCompiler);
  server.setSerializerCompiler(serializerCompiler);

  // Every error leaves through here, so the API has one error shape rather
  // than one per source. Set on the root instance, so route plugins inherit
  // both without opting in.
  server.setErrorHandler(errorHandler);
  server.setNotFoundHandler(notFoundHandler);

  await server.register(dbPlugin);
  await server.register(redisPlugin);
  // After redisPlugin: the limiter counts in the connection that plugin decorates.
  await server.register(rateLimitPlugin);

  // Helmet's defaults, unmodified. On JSON responses several of them are inert
  // (a CSP constrains nothing in a payload the browser never renders), but they
  // cost nothing and start working the moment anything here serves HTML. The
  // ones doing real work today are X-Content-Type-Options, which stops a
  // response being sniffed as something executable, and HSTS once TLS
  // terminates at the app rather than at a load balancer that already sets it.
  //
  // Cross-Origin-Resource-Policy: same-origin does not fight the CORS
  // allowlist below -- it governs no-cors loads, such as another site pulling
  // an endpoint in through a <script> tag, while a browser fetch() is still
  // decided by CORS.
  //
  // Revisit when adding API docs: Swagger UI is real HTML and the default CSP
  // will block its inline styles and scripts until configured.
  await server.register(import('@fastify/helmet'));
  await server.register(import('@fastify/cors'), {
    maxAge: 600,
    origin: env.CORS_ORIGINS,
    credentials: true,
  });

  // Health is mounted outside the version prefix: it is operational surface
  // rather than API surface, so a prober's URL should not change when the API
  // gains a /v2.
  await server.register(healthRoutes, {
    prefix: '/health',
  });

  // Routes
  await server.register(roomRoutes, {
    prefix: `/${API_VERSION}/rooms`,
  });

  return server;
};

// The instance buildApp returns, for anything that needs to name it -- a test
// helper holding one, or a function taking one as a parameter.
export type AppInstance = Awaited<ReturnType<typeof buildApp>>;
