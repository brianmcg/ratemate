// Statically imported, unlike helmet and cors: this one's type augmentation
// (request.cookies, unsignCookie, reply.setCookie) only reaches the program
// through a real import.
import createAjvCompiler, { type BuildCompilerFromPool } from '@fastify/ajv-compiler';
import cookie from '@fastify/cookie';
import fastify from 'fastify';
import { dbPlugin } from '@api/db/index.js';
import { authRoutes, healthRoutes, hotelRoutes, userRoutes } from '@api/routes/index.js';
import {
  env,
  errorHandler,
  logger,
  notFoundHandler,
  rateLimitPlugin,
  redisPlugin,
} from '@api/utils/index.js';

const API_VERSION = 'v1';

// Two ajv instances, chosen by which part of the request is being validated.
//
// A query string, a path segment and a header carry only text, so `50` has to
// be coerced to a number for any schema to accept it. A JSON body already has
// real types, and coercing one silently rewrites what the caller sent: without
// this split, `{"name": 42}` stores the hotel name "42", and `{"number": true}`
// stores room number 1. Both were 400s before this API validated with ajv.
//
// Built through the schema controller rather than setValidatorCompiler, because
// this form receives the schemas registered with addSchema. There are none
// today; a $ref added later would silently fail to resolve otherwise.
const buildValidator: BuildCompilerFromPool = (externalSchemas, serverOptions) => {
  const factory = createAjvCompiler();
  const coercing = factory(externalSchemas, serverOptions);
  // Cast because the options are a union with a JTD variant, in which
  // coerceTypes is `never`. This project never runs the compiler in JTD mode.
  // Everything else in serverOptions is carried through, so an ajv plugin added
  // in buildApp reaches both instances.
  //
  // Accurate for @fastify/ajv-compiler 4.0.6. Re-check both casts in this
  // function on a major upgrade; neither is needed if the package narrows these
  // types itself.
  const forBody = factory(externalSchemas, {
    ...serverOptions,
    customOptions: { ...serverOptions?.customOptions, coerceTypes: false },
  } as Parameters<typeof factory>[1]);

  // The package types a compiler as (schema) => fn, but Fastify calls it with
  // the whole route definition, which is the only way to reach httpPart. Also
  // accurate for 4.0.6. An unrecognised part coerces, which is what every part
  // except the body needs.
  return (...args) => {
    const { httpPart } = args[0] as { httpPart?: string };

    return httpPart === 'body' ? forBody(...args) : coercing(...args);
  };
};

export const buildApp = async () => {
  const server = fastify({
    bodyLimit: 1_000_000,
    trustProxy: env.TRUST_PROXY,
    // Not `logger: true`: the migration script runs outside Fastify and shares
    // this instance.
    loggerInstance: logger,
    ajv: {
      customOptions: {
        // Fastify defaults this to true, which STRIPS an unknown key and
        // answers 200. Every strict schema here depends on the rejection
        // instead. This fails open, so tests/utils/errors.test.ts guards it.
        removeAdditional: false,
      },
    },
    // Coercion is right for the query string and wrong for a JSON body. See
    // buildValidator above.
    schemaController: { compilersFactory: { buildValidator } },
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
