import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { requireHotelExists } from './admin.service.js';
import { type ResolveHotelScope, roomRoutes } from '@api/routes/rooms/rooms.routes.js';

// Scope from the path rather than the session, because the operator has no
// hotel of their own. Reachable only inside the admin plugin, whose hooks have
// already established that the caller is an administrator.
//
// The existence check lives here so an unknown hotel answers 404 instead of
// listing as empty, which would read as "no rooms" rather than "no hotel".
const scopeFromPath: ResolveHotelScope = async (request) => {
  const { hotelId } = request.params as { hotelId?: string };

  if (hotelId === undefined) {
    // Only reachable by mounting these routes without the :hotelId segment.
    throw new Error('admin room routes MUST be mounted under a :hotelId prefix');
  }

  await requireHotelExists(request.db, hotelId);

  return hotelId;
};

// The same five handlers the tenant surface uses. A second surface is a prefix
// and a resolver, not a second copy.
export const adminRoomRoutes: FastifyPluginAsyncZod = async (fastify) => {
  await fastify.register(roomRoutes(scopeFromPath), { prefix: '/hotels/:hotelId/rooms' });
};
