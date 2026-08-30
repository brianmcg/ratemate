import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import rateLimit, {
  type FastifyRateLimitOptions,
  type FastifyRateLimitStore,
} from '@fastify/rate-limit';
import { env } from './env.js';
import { RateLimitExceeded } from './errors.js';
import type { RedisClient } from './redis.js';

// Derived from the plugin, so these cannot drift from the version installed.
type IncrementCallback = Parameters<FastifyRateLimitStore['incr']>[1];
type ChildParameters = Parameters<FastifyRateLimitStore['child']>[0];

// The published type for child() says RouteOptions, which is not what arrives.
// The route is under `routeInfo`, as the plugin's own RedisStore reads it.
type StoreParameters = FastifyRateLimitOptions & {
  routeInfo?: { method?: string; url?: string };
};

// Empty for the global limit, so unoverridden routes share one allowance.
const namespaceFor = ({ routeInfo }: StoreParameters) =>
  routeInfo ? `${routeInfo.method ?? ''}${routeInfo.url ?? ''}-` : '';

// The plugin's own Redis store calls defineCommand, which this client lacks.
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

    // An overridden route MUST get its own key: sharing one lets unrelated traffic
    // spend its allowance, and PEXPIRE NX fixes the window to whoever went first.
    child(routeOptions: ChildParameters) {
      return new RedisRateLimitStore(routeOptions);
    }
  };

export const rateLimitPlugin = fp(async (fastify: FastifyInstance) => {
  await fastify.register(rateLimit, {
    max: env.RATE_LIMIT_MAX,
    timeWindow: env.RATE_LIMIT_WINDOW,
    store: createRedisStore(fastify.redis),
    // Fails open: an unreachable Redis serves traffic unlimited.
    skipOnError: true,
    // The plugin's own default returns a bare Error carrying only a statusCode,
    // which errorHandler reports as ERR_INTERNAL on a status meaning "retry later".
    errorResponseBuilder: (_request, context) => new RateLimitExceeded(context.after),
  });
});
