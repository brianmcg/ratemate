import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { adminHotelRoutes } from './admin.hotels.routes.js';
import { adminUserRoutes } from './admin.users.routes.js';
import { requireHotelExists } from './admin.service.js';
import { roomRoutes } from '@api/routes/rooms/rooms.routes.js';
import type { ResolveHotelScope } from '@api/routes/scope.js';
import { authenticate, requireAdmin, requireCsrf } from '@api/utils/index.js';

// Scope from the path rather than the session, because the operator has no
// hotel of their own. The existence check lives here so an unknown hotel
// answers 404 instead of listing as empty, which would read as "no rooms"
// rather than "no hotel".
//
// One resolver for every hotel-scoped resource mounted below.
const scopeFromPath: ResolveHotelScope = async (request) => {
  const { hotelId } = request.params as { hotelId?: string };

  if (hotelId === undefined) {
    // Only reachable by mounting a resource without the :hotelId segment.
    throw new Error('a hotel-scoped admin resource MUST be mounted under a :hotelId prefix');
  }

  await requireHotelExists(request.db, hotelId);

  return hotelId;
};

// The operator's surface, and the only unscoped one in the application.
//
// The guards are hooks here rather than options on each route, and everything
// below is registered as a child, so a route added later is guarded by
// construction. A new hotel-scoped resource is one line.
export const adminRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.addHook('preHandler', authenticate);
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', requireCsrf);

  await fastify.register(adminHotelRoutes);
  await fastify.register(adminUserRoutes);

  await fastify.register(roomRoutes(scopeFromPath), { prefix: '/hotels/:hotelId/rooms' });
};
