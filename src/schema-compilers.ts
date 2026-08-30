import createAjvCompiler, { type BuildCompilerFromPool } from '@fastify/ajv-compiler';

// @fastify/ajv-compiler types a compiler as `(schema) => fn`, but Fastify calls
// it with the whole route definition, which is the only way to reach `httpPart`.
type ExternalSchemas = Parameters<BuildCompilerFromPool>[0];
type CompilerOptions = { customOptions?: Record<string, unknown> };
// Spelled out rather than `string`, so a typo in the dispatch below fails to
// compile. A part renamed upstream still passes, and only the tests catch that.
type HttpPart = 'body' | 'headers' | 'params' | 'querystring';
type RouteValidator = (route: { httpPart?: HttpPart }) => unknown;
type AjvFactory = () => (schemas: ExternalSchemas, options: CompilerOptions) => RouteValidator;

const createCompiler = createAjvCompiler as unknown as AjvFactory;

// Fastify defaults removeAdditional to true, which strips an unknown key and
// answers 200. Every strict schema here depends on the rejection instead.
export const ajvOptions = {
  customOptions: {
    removeAdditional: false,
  },
};

// A schema controller rather than setValidatorCompiler, because this form
// receives the schemas registered with addSchema, so a $ref resolves.
export const createSchemaController = () => {
  // Per buildApp, so apps built and closed independently do not share a pool.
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

    // Coercing a JSON body rewrites what the caller sent: `{"name": 42}` would
    // store the hotel name "42". Every other part carries only text.
    return (route) => (route.httpPart === 'body' ? forBody(route) : coercing(route));
  }) as BuildCompilerFromPool;

  return { compilersFactory: { buildValidator } };
};
