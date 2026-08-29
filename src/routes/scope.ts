import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyRequest } from 'fastify';
import { authenticate, requireCsrf, requireHotel } from '@api/utils/index.js';

// Which hotel a request operates on. This is the only thing that differs
// between the tenant surface and the operator's, so it is the only thing a
// resource module is parameterised by.
export type ResolveHotelScope = (request: FastifyRequest) => Promise<string>;

// A getter over the session with no setter, so this cannot be influenced by the
// caller. It is the reason a tenant route needs no ownership check.
export const scopeFromSession: ResolveHotelScope = async (request) => request.hotelId;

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
