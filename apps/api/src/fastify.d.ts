import type { Database } from './db/index.js';
import type { HotelSummary } from './routes/hotels/hotels.schema.js';
import type { AuthenticatedUser, RedisClient, RequestSession } from './utils/index.js';

declare module 'fastify' {
  // oxlint-disable-next-line typescript/consistent-type-definitions
  interface FastifyInstance {
    db: Database;
    redis: RedisClient;
  }

  // oxlint-disable-next-line typescript/consistent-type-definitions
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
    // Present only when scope came from a path segment; resolving `me` reads no
    // row. Carries the owner, so the route answering from it needs no re-read.
    resolvedHotel?: HotelSummary;
  }
}
