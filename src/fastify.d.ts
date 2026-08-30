import type { Database } from './db/index.js';
import type { Hotel } from './db/schema/index.js';
import type { AuthenticatedUser, RedisClient, RequestSession } from './utils/index.js';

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
    // Non-optional on purpose: reading it on a route without `authenticate` is a
    // wiring mistake, and throws rather than scoping silently to nothing.
    user: AuthenticatedUser;
    // Carries the csrf token and the id logout destroys.
    session: RequestSession;
    // Set by the hotel subtree's scope hook, never from an unchecked segment.
    hotelId: string;
    // Present only when scope came from a path segment; resolving `me` reads no row.
    resolvedHotel?: Hotel;
  }
}
