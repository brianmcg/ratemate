import type { db } from './db';
import type { Redis } from './utils';

declare module 'fastify' {
  // eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- module augmentation requires an interface, not a type
  interface FastifyRequest {
    db: typeof db;
    redis: typeof Redis;
  }
}
