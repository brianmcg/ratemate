import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import rateLimit, {
  type FastifyRateLimitOptions,
  type FastifyRateLimitStore,
} from '@fastify/rate-limit';
import { env } from './env.js';
import type { RedisClient } from './redis.js';

// Derived from the plugin rather than redeclared, so the signature cannot drift
// out of step with the version installed.
type IncrementCallback = Parameters<FastifyRateLimitStore['incr']>[1];
type ChildParameters = Parameters<FastifyRateLimitStore['child']>[0];

// What the plugin actually constructs a store with: its own options, plus --
// for a store built by child() -- the route under `routeInfo`. The published
// type for child() says RouteOptions, which is not what arrives at runtime, so
// this names the field the plugin's own RedisStore reads.
type StoreParameters = FastifyRateLimitOptions & {
  routeInfo?: { method?: string; url?: string };
};

// Empty for the global limit, so every route without an override goes on
// sharing one allowance per client. Only a route that declares its own
// rateLimit config reaches child(), and that is exactly the route that needs a
// counter of its own.
const namespaceFor = ({ routeInfo }: StoreParameters) =>
  routeInfo ? `${routeInfo.method ?? ''}${routeInfo.url ?? ''}-` : '';

// The plugin's own Redis store is built for ioredis -- it calls defineCommand,
// which node-redis does not have -- so the counter lives here instead, on the
// connection the app already owns. The client is captured in a closure because
// the plugin constructs the store itself and passes through only its own
// options, so there is no way to hand it one.
const createRedisStore = (redisClient: RedisClient) =>
  class RedisRateLimitStore {
    private readonly namespace: string;

    constructor(parameters: StoreParameters) {
      this.namespace = namespaceFor(parameters);
    }

    incr(key: string, callback: IncrementCallback, timeWindow: number) {
      redisClient
        .incrementInWindow(`ratelimit:${this.namespace}${key}`, timeWindow)
        .then((result) => {
          callback(null, result);
        })
        .catch((error: unknown) => {
          callback(error instanceof Error ? error : new Error(String(error)));
        });
    }

    // A route with its own max/timeWindow needs its own key. One shared counter
    // is wrong in both directions: unrelated traffic spends the stricter route's
    // allowance, and because the window is anchored by PEXPIRE ... NX, whichever
    // route incremented first fixes the deadline for every other -- silently
    // collapsing a 15-minute login window to the global minute.
    child(routeOptions: ChildParameters) {
      return new RedisRateLimitStore(routeOptions);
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
