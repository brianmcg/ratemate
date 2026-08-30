import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';

// Exempt like the probes: tooling refetches the document, and a throttled read
// of the documentation is not what the limiter is for.
//
// No response schema: fast-json-stringify follows one, and would drop every key
// of the document. `hide` keeps this route out of what it serves.
const routeOptions = { config: { rateLimit: false }, schema: { hide: true } };

export const docsRoutes: FastifyPluginAsyncTypebox = async (fastify) => {
  fastify.get('/json', routeOptions, async () => fastify.swagger());
};
