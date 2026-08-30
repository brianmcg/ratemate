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

// @fastify/ajv-compiler 4.0.6 describes itself inaccurately for the mode this
// project runs, in two ways. It declares a compiler as `(schema) => fn`, when
// Fastify in fact calls it with the whole route definition -- the only way to
// reach `httpPart`. And it types its options as a union whose JTD branch
// forbids `coerceTypes`, which this project needs to set.
//
// The correction is applied once, here. Everything below it is plain code.
// Delete this and use the package's own types once it narrows them.
type ExternalSchemas = Parameters<BuildCompilerFromPool>[0];
type CompilerOptions = { customOptions?: Record<string, unknown> };
// The four parts Fastify passes, spelled out rather than `string`. A typo in
// the dispatch below is then a compile error: `'Body'` does not typecheck.
//
// That is the limit of what the type checks. The shape reaches the program
// through the cast below, so a `httpPart` renamed upstream would still compile,
// read as undefined, and send every body down the coercing branch. Only the
// tests catch that: tests/app.test.ts probes the compilers directly, and
// hotels, rooms and auth each pin it at a real route.
type HttpPart = 'body' | 'headers' | 'params' | 'querystring';
type RouteValidator = (route: { httpPart?: HttpPart }) => unknown;
type AjvFactory = () => (schemas: ExternalSchemas, options: CompilerOptions) => RouteValidator;

const createCompiler = createAjvCompiler as unknown as AjvFactory;

// Two ajv instances, chosen by which part of the request is being validated.
//
// A query string, a path segment and a header carry only text, so `50` has to
// be coerced to a number for any schema to accept it. A JSON body already has
// real types, and coercing one silently rewrites what the caller sent: without
// this split `{"name": 42}` stores the hotel name "42", `{"number": true}`
// stores room number 1, and `{"number": null}` stores 0. All were 400s before
// this API validated with ajv. Fastify declined to add an option for this and
// pointed at this hook instead -- fastify/fastify#3121.
//
// An unrecognised part coerces, which is what every part except the body wants.
//
// Built through the schema controller rather than setValidatorCompiler, because
// this form receives the schemas registered with addSchema. There are none
// today; a $ref added later would silently fail to resolve otherwise.
// Fastify calls this once per encapsulation context that sets up a validator,
// five times for this app. The factory holds the pool that makes those five
// share two ajv instances rather than build ten: it keys on the external
// schemas and the options, which differ only by `coerceTypes`. Built inside a
// closure per call to buildApp, so instances that are built and closed
// independently -- which the test suite does for every file -- do not share
// one, for the same reason `db` and `redis` are per-instance factories.
const createBuildValidator = () => {
  const factory = createCompiler();

  return ((externalSchemas: ExternalSchemas, serverOptions: CompilerOptions): RouteValidator => {
    const coercing = factory(externalSchemas, serverOptions);
    const forBody = factory(externalSchemas, {
      ...serverOptions,
      customOptions: { ...serverOptions.customOptions, coerceTypes: false },
    });

    return (route) => (route.httpPart === 'body' ? forBody(route) : coercing(route));
  }) as BuildCompilerFromPool;
};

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
    ajv: {
      customOptions: {
        // Fastify defaults this to true, which STRIPS an unknown key and
        // answers 200. Every strict schema here depends on the rejection
        // instead. This fails open, so tests/app.test.ts guards it.
        removeAdditional: false,
      },
    },
    // Coercion is right for the query string and wrong for a JSON body. See
    // createBuildValidator above.
    schemaController: { compilersFactory: { buildValidator: createBuildValidator() } },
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
