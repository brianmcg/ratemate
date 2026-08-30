import createAjvCompiler, { type BuildCompilerFromPool } from '@fastify/ajv-compiler';

// How this app compiles the schemas it validates with. Two settings, both
// passed to fastify() by buildApp, and both fail open: a route that stops
// enforcing keeps answering 200 rather than erroring. tests/app.test.ts probes
// each one directly.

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

// Fastify defaults removeAdditional to true, which STRIPS an unknown key and
// answers 200. Every strict schema here depends on the rejection instead.
//
// Fastify hands these on as the `serverOptions` the factory below is called
// with, so both ajv instances inherit them. That is what makes a strict body
// schema reject rather than strip.
export const ajvOptions = {
  customOptions: {
    removeAdditional: false,
  },
};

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
// schemas and the options, which differ only by `coerceTypes`.
//
// Called per buildApp, so instances that are built and closed independently --
// which the test suite does for every file -- do not share a pool, for the same
// reason `db` and `redis` are per-instance factories.
export const createSchemaController = () => {
  const factory = createCompiler();

  const buildValidator = ((
    externalSchemas: ExternalSchemas,
    serverOptions: CompilerOptions,
  ): RouteValidator => {
    const coercing = factory(externalSchemas, serverOptions);
    const forBody = factory(externalSchemas, {
      ...serverOptions,
      customOptions: { ...serverOptions.customOptions, coerceTypes: false },
    });

    return (route) => (route.httpPart === 'body' ? forBody(route) : coercing(route));
  }) as BuildCompilerFromPool;

  return { compilersFactory: { buildValidator } };
};
