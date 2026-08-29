import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { adminHotelRoutes } from './admin.hotels.routes.js';
import { adminUserRoutes } from './admin.users.routes.js';
import { authenticate, requireAdmin, requireCsrf } from '@api/utils/index.js';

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
};
