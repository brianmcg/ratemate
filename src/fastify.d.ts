import type { Database } from './db';
import type { Redis } from './utils';

declare module 'fastify' {
  // eslint-disable-next-line @typescript-eslint/consistent-type-definitions
  interface FastifyInstance {
    db: Database;
    redis: typeof Redis;
  }

  // eslint-disable-next-line @typescript-eslint/consistent-type-definitions
  interface FastifyRequest {
    db: Database;
    redis: typeof Redis;
  }
}
