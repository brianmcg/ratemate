import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import * as redis from 'redis';
import type { RedisClientType } from 'redis';
import { env } from './env';
import { Logger } from './logger';

type RedisPrefixes = 'session' | 'visits' | 'ratelimit';
type RedisKey = `${RedisPrefixes}:${string | number}` | RedisPrefixes;

class RedisClient {
  private readonly client: RedisClientType;

  constructor(client: RedisClientType) {
    this.client = client;
  }

  /**
   Sets a value for the given key.
   @param key Key of the value to set
   @param value Value to set
   @param options Options for the value to set

   @example
   await redisClient.set("session:user_xxx", new Date().toISOString());
   await redisClient.set("visits", "1");
   */
  async set(key: RedisKey, value: string, options?: redis.SetOptions) {
    await this.client.set(key, value, options);
  }

  /**
   Increments the value for the given key and returns the new value. Returning
   it lets a caller read and increment in one atomic step, rather than issuing a
   separate get that another request can interleave with.
   @param key Key of the counter
   @example
   const visits = await redisClient.incr("visits");
   */
  async incr(key: RedisKey): Promise<number> {
    return this.client.incr(key);
  }

  async decr(key: RedisKey): Promise<number> {
    return this.client.decr(key);
  }

  /**
   Gets the value for the given key, or undefined if the key is not set. Redis
   values are always strings; parse into a richer type at the call site. The
   underlying client reports a missing key as null, normalised here to undefined
   so the declared type matches the value callers actually receive.
   @param key Key of the value to get
   @example
   const value = await redisClient.get("session:user_xxx");
   const visits = Number(await redisClient.get("visits"));
   */
  async get(key: RedisKey): Promise<string | undefined> {
    return (await this.client.get(key)) ?? undefined;
  }

  /**
   Deletes the given key.
   @param key Key of the value to delete
   @example
   await redisClient.del("session:user_xxx");
   await redisClient.del("visits");
   */
  async del(key: RedisKey) {
    await this.client.del(key);
  }

  /**
   Increments a counter inside a fixed window, starting the window on the first
   increment, and reports how much of the window is left.
   @param key Key of the counter
   @param windowMs Length of the window in milliseconds
   @example
   const { current, ttl } = await redisClient.incrementInWindow("ratelimit:1.2.3.4", 60_000);
   */
  async incrementInWindow(key: RedisKey, windowMs: number) {
    // A single round trip. PEXPIRE ... NX sets the deadline only when the key
    // has none, so the window stays anchored to the first request rather than
    // sliding forward on every one.
    const replies = await this.client
      .multi()
      .incr(key)
      .pExpire(key, windowMs, 'NX')
      .pTTL(key)
      .exec();

    const [current, , ttl] = replies as unknown as [number, number, number];

    return { current, ttl };
  }

  async close() {
    // A graceful close waits for a server reply, which never arrives if the
    // connection is already down -- that would hang shutdown indefinitely.
    // When the client isn't ready, tear the socket down directly instead.
    if (this.client.isReady) {
      await this.client.close();
    } else {
      this.client.destroy();
    }
  }
}

// A factory rather than a module-level singleton: each Fastify instance owns
// its own connection, opened and closed with that instance's lifecycle (see
// redisPlugin). A shared singleton would leak across instances that build
// and close their own app, as an integration test suite would.
const createRedisClient = async () => {
  const client = redis.createClient({
    url: env.REDIS_URL,
    // Reject commands issued while disconnected instead of queueing them until
    // the connection returns. The queue is unbounded and has no deadline, so a
    // redis outage would otherwise hang every request that touches it -- which,
    // with rate limiting in front of the whole app, means every request.
    disableOfflineQueue: true,
  });

  // The redis client emits 'error' for every socket failure, including ones it
  // recovers from on its own by reconnecting. Throwing here would escape as an
  // uncaught exception and take the whole process down, so this only logs; a
  // failed initial connection is surfaced by the connect() below rejecting.
  client.on('error', (error: unknown) => {
    Logger.error('REDIS', `Connection error: ${String(error)}`);
  });

  client.on('connect', () => {
    Logger.info('REDIS', 'Connected');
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
    Logger.info('SHUTDOWN', 'Closed redis connection');
  });
});

export { redisPlugin, RedisClient, type RedisPrefixes };
