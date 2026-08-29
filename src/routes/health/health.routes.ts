import {
  type FastifyPluginAsyncZod,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import { liveResponseSchema, readyResponseSchema } from './health.schema.js';
import { checkPostgres, checkRedis } from './health.service.js';

// Probes MUST be exempt from rate limiting: a throttled probe returns 429,
// which reads as unhealthy and removes a working instance.
const routeConfig = { rateLimit: false };

export const healthRoutes: FastifyPluginAsyncZod = async (fastify) => {
  // Zod, set here rather than on the root instance, so this module keeps
  // validating as it does today while other modules move to JSON Schema.
  // Task 2 deletes these two lines. See docs/decisions/0002.
  fastify.setValidatorCompiler(validatorCompiler);
  fastify.setSerializerCompiler(serializerCompiler);

  // Liveness MUST check nothing else: a failure restarts the container, which
  // cures nothing wrong with a dependency.
  fastify.get(
    '/live',
    { config: routeConfig, schema: { response: { 200: liveResponseSchema } } },
    async () => ({ status: 'ok' }) as const,
  );

  // Readiness decides whether this instance receives traffic. Redis only
  // degrades, since the limiter runs skipOnError; postgres alone sets the
  // status code.
  fastify.get(
    '/ready',
    {
      config: routeConfig,
      schema: { response: { 200: readyResponseSchema, 503: readyResponseSchema } },
    },
    async (request, reply) => {
      // Concurrent: sequential timeouts would double the worst case.
      const [postgresUp, redisUp] = await Promise.all([
        checkPostgres(request.db),
        checkRedis(request.redis),
      ]);

      const body = {
        status: postgresUp ? (redisUp ? 'ok' : 'degraded') : 'error',
        postgres: postgresUp ? 'up' : 'down',
        redis: redisUp ? 'up' : 'down',
      } as const;

      if (!postgresUp) {
        return reply.code(503).send(body);
      }

      return body;
    },
  );
};
