import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { Static } from 'typebox';
import { liveResponseSchema, readyResponseSchema } from './health.schema.js';
import { checkPostgres, checkRedis } from './health.service.js';
import { anonymous } from '@api/openapi.js';

// Probes MUST be exempt from rate limiting: a throttled probe returns 429,
// which reads as unhealthy and removes a working instance.
const routeConfig = { rateLimit: false };

// Redis only degrades, since the limiter runs skipOnError. Postgres alone
// decides whether this instance can serve.
const readyStatus = (
  isPostgresUp: boolean,
  isRedisUp: boolean,
): Static<typeof readyResponseSchema>['status'] => {
  if (!isPostgresUp) {
    return 'error';
  }

  return isRedisUp ? 'ok' : 'degraded';
};

export const healthRoutes: FastifyPluginAsyncTypebox = async (fastify) => {
  // Liveness MUST check nothing else: a failure restarts the container, which
  // cures nothing wrong with a dependency.
  fastify.get(
    '/live',
    {
      config: routeConfig,
      schema: {
        tags: ['Health'],
        summary: 'Report that the process is running',
        security: anonymous,
        response: { 200: liveResponseSchema },
      },
    },
    async () => ({ status: 'ok' }) as const,
  );

  fastify.get(
    '/ready',
    {
      config: routeConfig,
      schema: {
        tags: ['Health'],
        summary: 'Report whether each dependency is reachable',
        security: anonymous,
        response: { 200: readyResponseSchema, 503: readyResponseSchema },
      },
    },
    async (request, reply) => {
      // Concurrent: sequential timeouts would double the worst case.
      const [postgresUp, redisUp] = await Promise.all([
        checkPostgres(request.db),
        checkRedis(request.redis),
      ]);

      const body = {
        status: readyStatus(postgresUp, redisUp),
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
