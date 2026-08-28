import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { liveResponseSchema, readyResponseSchema } from './health.schema.js';
import { checkPostgres, checkRedis } from './health.service.js';

// Probes come from a handful of sources at a fixed interval -- kubelet, a load
// balancer, monitoring -- and share the limiter's per-IP allowance with real
// traffic. A throttled probe returns 429, which reads as unhealthy and would
// take a working instance out of rotation, so health is exempt.
const routeConfig = { rateLimit: false };

export const healthRoutes: FastifyPluginAsyncZod = async (fastify) => {
  // Liveness: is this process still working? Deliberately checks nothing else.
  // A liveness failure tells the orchestrator to kill and restart the
  // container, and restarting cures nothing that is wrong with a database --
  // it would turn a recoverable outage into every replica cycling at once.
  fastify.get(
    '/live',
    { config: routeConfig, schema: { response: { 200: liveResponseSchema } } },
    async () => ({ status: 'ok' }) as const,
  );

  // Readiness: should this instance receive traffic right now? A failure here
  // removes it from rotation and leaves it running to recover.
  //
  // Postgres and Redis are not weighted equally, matching how the app already
  // treats them: the rate limiter runs skipOnError, so Redis being down
  // degrades a feature rather than stopping the app from serving. Failing
  // readiness for it would pull out an instance that is still able to answer.
  // Postgres is load-bearing -- without it the resource routes cannot work --
  // so it alone decides the status code.
  fastify.get(
    '/ready',
    {
      config: routeConfig,
      schema: { response: { 200: readyResponseSchema, 503: readyResponseSchema } },
    },
    async (request, reply) => {
      // Concurrently: two sequential timeouts would double the worst case.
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
