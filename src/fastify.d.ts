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
    // Set by the `authenticate` preHandler. Declared non-optional for
    // ergonomics: reading it on a route without that preHandler is a wiring
    // mistake, and throws rather than scoping silently to nothing.
    user: AuthenticatedUser;
    // Set alongside `user`. Carries the csrf token and the id logout destroys.
    session: RequestSession;
    // Derived from `user` or from an authorized path segment, never from an
    // unchecked one. Set by the hotel subtree's scope hook.
    hotelId: string;
    // The row that hook already read, where it read one. Present only when
    // scope came from a path segment; a caller's own hotel is not fetched to
    // resolve it.
    resolvedHotel?: Hotel;
  }
}
