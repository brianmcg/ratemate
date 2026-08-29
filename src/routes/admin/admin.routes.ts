import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { adminHotelRoutes } from './admin.hotels.routes.js';
import { adminRoomRoutes } from './admin.rooms.routes.js';
import { adminUserRoutes } from './admin.users.routes.js';
import { authenticate, requireAdmin, requireCsrf } from '@api/utils/index.js';

// The operator's surface, and the only unscoped one in the application.
//
// The guards are hooks here rather than options on each route, and the three
// resource modules are registered as children so they inherit them. A route
// added to any of them is guarded by construction rather than by remembering.
export const adminRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.addHook('preHandler', authenticate);
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', requireCsrf);

  await fastify.register(adminHotelRoutes);
  await fastify.register(adminRoomRoutes);
  await fastify.register(adminUserRoutes);
};
