import type { Database } from './db/index.js';
import type { AuthenticatedUser, RedisClient } from './utils/index.js';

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
    // Set by the `authenticate` preHandler. Declared non-optional for
    // ergonomics: reading it on a route without that preHandler is a wiring
    // mistake, and throws rather than scoping silently to nothing.
    user: AuthenticatedUser;
    // Derived from `user`, never from client input.
    hotelId: string;
  }
}
