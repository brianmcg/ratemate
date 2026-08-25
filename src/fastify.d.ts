import type { Database } from './db';
import type { RedisClient } from './utils';

declare module 'fastify' {
  // eslint-disable-next-line @typescript-eslint/consistent-type-definitions
  interface FastifyInstance {
    db: Database;
    redis: RedisClient;
  }

  // eslint-disable-next-line @typescript-eslint/consistent-type-definitions
  interface FastifyRequest {
    db: Database;
    redis: RedisClient;
  }
}
