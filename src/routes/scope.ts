import { eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Database } from '@api/db/index.js';
import { hotels } from '@api/db/schema/index.js';
import { authenticate, httpError, requireCsrf, requireHotel } from '@api/utils/index.js';

// Which hotel a request operates on. This is the only thing that differs
// between the tenant surface and the operator's, so it is the only thing a
// resource module is parameterised by.
export type ResolveHotelScope = (request: FastifyRequest) => Promise<string>;

// A getter over the session with no setter, so this cannot be influenced by the
// caller. It is the reason a tenant route needs no ownership check.
export const scopeFromSession: ResolveHotelScope = async (request) => {
  if (request.user.hotelId === null) {
    throw httpError(403, 'This account has no hotel');
  }

  return request.user.hotelId;
};

// Mounts a hotel-scoped resource on the tenant surface. The three guards are
// applied here rather than copied into each resource, so a new resource cannot
// be added with one of them missing.
type ScopedRoutes = (resolveScope: ResolveHotelScope) => FastifyPluginAsyncZod;

export const tenantScoped = (routes: ScopedRoutes): FastifyPluginAsyncZod =>
  async function (fastify) {
    fastify.addHook('preHandler', authenticate);
    fastify.addHook('preHandler', requireHotel);
    fastify.addHook('preHandler', requireCsrf);

    await fastify.register(routes(scopeFromSession));
  };

// `me` means the caller's own, which the server already knows. Asking a client
// to restate its own id invites it sending the wrong one.
export const hotelScopeParametersSchema = z.object({
  hotelId: z.union([z.literal('me'), z.uuid()]),
});

const hotelExists = async (database: Database, id: string): Promise<boolean> => {
  const [hotel] = await database.select({ id: hotels.id }).from(hotels).where(eq(hotels.id, id));

  return hotel !== undefined;
};

// The single place that decides which hotel a request may touch.
//
// Explicit allows and a terminal deny. A role added later that forgets to add
// its branch is refused rather than admitted, which is the direction a mistake
// here MUST fail in.
export const resolveHotelScope = async (request: FastifyRequest): Promise<string> => {
  const { hotelId } = request.params as { hotelId?: string };

  if (hotelId === undefined) {
    // A wiring mistake, not a client error.
    throw new Error('a hotel-scoped route MUST be mounted under a :hotelId prefix');
  }

  if (hotelId === 'me') {
    if (request.user.hotelId === null) {
      throw httpError(403, 'This account has no hotel');
    }

    return request.user.hotelId;
  }

  if (request.user.role === 'admin') {
    // Checked here so an unknown hotel answers 404 rather than scoping to
    // nothing, which would read as "no rooms" instead of "no hotel".
    if (!(await hotelExists(request.db, hotelId))) {
      throw httpError(404, 'Hotel not found');
    }

    return hotelId;
  }

  if (request.user.hotelId === hotelId) {
    return hotelId;
  }

  // Existence is not disclosed, so this is 404 rather than 403.
  throw httpError(404, 'Hotel not found');
};
