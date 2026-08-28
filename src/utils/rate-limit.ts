import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import rateLimit, { type FastifyRateLimitStore } from '@fastify/rate-limit';
import { env } from './env.js';
import type { RedisClient } from './redis.js';

// Derived from the plugin rather than redeclared, so the signature cannot drift
// out of step with the version installed.
type IncrementCallback = Parameters<FastifyRateLimitStore['incr']>[1];

// The plugin's own Redis store is built for ioredis -- it calls defineCommand,
// which node-redis does not have -- so the counter lives here instead, on the
// connection the app already owns. The client is captured in a closure because
// the plugin constructs the store itself and passes through only its own
// options, so there is no way to hand it one.
const createRedisStore = (redisClient: RedisClient) =>
  class RedisRateLimitStore {
    incr(key: string, callback: IncrementCallback, timeWindow: number) {
      redisClient
        .incrementInWindow(`ratelimit:${key}`, timeWindow)
        .then((result) => {
          callback(null, result);
        })
        .catch((error: unknown) => {
          callback(error instanceof Error ? error : new Error(String(error)));
        });
    }

    // Per-route overrides pass their own timeWindow into incr, so a single
    // instance serves every route.
    child() {
      return this;
    }
  };

export const rateLimitPlugin = fp(async (fastify: FastifyInstance) => {
  await fastify.register(rateLimit, {
    max: env.RATE_LIMIT_MAX,
    timeWindow: env.RATE_LIMIT_WINDOW,
    store: createRedisStore(fastify.redis),
    // Counting in Redis rather than in-process, so the limit is shared by every
    // replica instead of each one granting the full allowance separately.
    //
    // Fails open: if Redis is unreachable the request is served unlimited
    // rather than rejected, matching the rest of the app's treatment of Redis
    // as non-essential. Flip this to false if you would rather shed traffic
    // than lose the limit.
    skipOnError: true,
  });
});
