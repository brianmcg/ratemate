import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import * as redis from 'redis';
import type { RedisClientType } from 'redis';
import { env } from './env.js';
import { logger } from './logger.js';

// A namespace SHOULD be added here with the method that writes it.
type RedisPrefixes = 'ratelimit' | 'session';
type RedisKey = `${RedisPrefixes}:${string | number}` | RedisPrefixes;

class RedisClient {
  private readonly client: RedisClientType;

  constructor(client: RedisClientType) {
    this.client = client;
  }

  async incrementInWindow(
    key: RedisKey,
    windowMs: number,
  ): Promise<{ current: number; ttl: number }> {
    // NX anchors the window to the first request instead of sliding it.
    const replies = await this.client
      .multi()
      .incr(key)
      .pExpire(key, windowMs, 'NX')
      .pTTL(key)
      .exec();

    // The client types exec() as `any`, and a non-number reaching the limiter's
    // arithmetic produces a silent NaN.
    const [current, , ttl] = replies as unknown[];

    if (typeof current !== 'number' || typeof ttl !== 'number') {
      throw new TypeError(`Unexpected redis reply for ${key}: expected numbers from INCR and PTTL`);
    }

    return { current, ttl };
  }

  async setWithTtl(key: RedisKey, value: string, ttlSeconds: number): Promise<void> {
    await this.client.set(key, value, { expiration: { type: 'EX', value: ttlSeconds } });
  }

  // Reading pushes the expiry out, so a key in active use does not lapse.
  async getAndRefresh(key: RedisKey, ttlSeconds: number): Promise<string | undefined> {
    const replies = await this.client.multi().get(key).expire(key, ttlSeconds).exec();

    // The client types exec() as `any`, so the reply MUST be verified.
    const [value] = replies as unknown[];

    if (value !== null && typeof value !== 'string') {
      throw new TypeError(`Unexpected redis reply for ${key}: expected a string from GET`);
    }

    return value ?? undefined;
  }

  async remove(key: RedisKey): Promise<void> {
    await this.client.del(key);
  }

  // The signal rejects a command not yet sent, but does NOT abort one in flight:
  // RESP has no per-command cancellation, so callers MUST keep their own deadline.
  async ping(signal?: AbortSignal): Promise<void> {
    const client = signal ? this.client.withAbortSignal(signal) : this.client;

    await client.ping();
  }

  async close() {
    // A graceful close awaits a reply that never comes on a dead connection.
    if (this.client.isReady) {
      await this.client.close();
    } else {
      this.client.destroy();
    }
  }
}

// A factory, not a singleton: instances built and closed independently would
// otherwise leak across each other.
const createRedisClient = async () => {
  const client = redis.createClient({
    url: env.REDIS_URL,
    // The offline queue is unbounded and has no deadline, and the limiter runs in
    // front of every route, so an outage would hang every request.
    disableOfflineQueue: true,
  });

  // MUST NOT throw: 'error' fires on recoverable socket failures, and an uncaught
  // exception here kills the process.
  client.on('error', (error: unknown) => {
    logger.error({ err: error }, 'redis connection error');
  });

  client.on('connect', () => {
    logger.info('redis connected');
  });

  await client.connect();

  return new RedisClient(client);
};

const redisPlugin = fp(async (fastify: FastifyInstance) => {
  const redisClient = await createRedisClient();

  fastify.decorate('redis', redisClient);

  fastify.decorateRequest('redis', {
    getter() {
      return this.server.redis;
    },
  });

  fastify.addHook('onClose', async () => {
    await redisClient.close();
    fastify.log.info('closed redis connection');
  });
});

export { redisPlugin, RedisClient, type RedisPrefixes };
