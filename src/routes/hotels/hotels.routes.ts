import {
  type FastifyPluginAsyncZod,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  hotelBodySchema,
  hotelListResponseSchema,
  hotelResponseSchema,
  toHotelResponse,
} from './hotels.schema.js';
import {
  createOwnHotel,
  deleteOwnHotel,
  findAllHotels,
  findHotelById,
  renameOwnHotel,
} from './hotels.service.js';
import { roomRoutes } from '@api/routes/rooms/rooms.routes.js';
import { hotelScopeParametersSchema, resolveHotelScope } from '@api/routes/scope.js';
import {
  AdminCannotOwnHotel,
  authenticate,
  errorResponseSchema,
  mapPage,
  HotelNotFound,
  paginationQuerySchema,
  requireAdmin,
  requireCsrf,
} from '@api/utils/index.js';

// Everything a caller may reach with a hotel named in the path. The scope hook
// is registered once here, so a route added beneath it inherits authorization
// rather than remembering it -- including resources mounted under this prefix
// by other modules.
export const hotelScopedRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.addHook('preHandler', async (request) => {
    request.hotelId = await resolveHotelScope(request);
  });

  fastify.get(
    '/',
    {
      schema: {
        params: hotelScopeParametersSchema,
        response: {
          200: hotelResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      // The scope hook read this row when scope came from the path. Fetching it
      // again would be the same query twice in one request.
      const hotel = request.resolvedHotel ?? (await findHotelById(request.db, request.hotelId));

      if (!hotel) {
        throw new HotelNotFound();
      }

      return toHotelResponse(hotel);
    },
  );

  fastify.patch(
    '/',
    {
      schema: {
        params: hotelScopeParametersSchema,
        body: hotelBodySchema,
        response: {
          200: hotelResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const hotel = await renameOwnHotel(request.db, request.hotelId, request.body);

      if (!hotel) {
        throw new HotelNotFound();
      }

      return toHotelResponse(hotel);
    },
  );

  // Hotel-scoped resources mount here. They inherit the scope hook above, so a
  // resource added to this list is authorized by construction. One line each,
  // serving the owner and the operator alike.
  await fastify.register(roomRoutes, { prefix: '/rooms' });

  fastify.delete(
    '/',
    {
      schema: {
        params: hotelScopeParametersSchema,
        response: {
          204: z.void(),
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      // Cascades the rooms and nulls the owner's hotel_id, so the account
      // survives and may create another.
      await deleteOwnHotel(request.db, request.hotelId);

      return reply.code(204).send();
    },
  );
};

// The hotels tree. The collection names no hotel, so it carries no scope hook;
// everything under /:hotelId does.
export const hotelRoutes: FastifyPluginAsyncZod = async (fastify) => {
  // Zod, set here rather than on the root instance, so this module keeps
  // validating as it does today while other modules move to JSON Schema.
  // Task 4 deletes these two lines. See docs/decisions/0002.
  fastify.setValidatorCompiler(validatorCompiler);
  fastify.setSerializerCompiler(serializerCompiler);

  fastify.addHook('preHandler', authenticate);
  fastify.addHook('preHandler', requireCsrf);

  // The only hotels route with no hotel named, so it carries no scope and needs
  // its own guard. Everything else here is authorized by the subtree hook.
  fastify.get(
    '/',
    {
      preHandler: requireAdmin,
      schema: {
        querystring: paginationQuerySchema,
        response: {
          200: hotelListResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const page = await findAllHotels(request.db, request.query);

      return mapPage(page, toHotelResponse);
    },
  );

  fastify.post(
    '/',
    {
      schema: {
        body: hotelBodySchema,
        response: {
          201: hotelResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      // The operator owns no hotel, and `me` depends on that staying true.
      // Nothing else in the model produces an administrator with one.
      if (request.user.role === 'admin') {
        throw new AdminCannotOwnHotel();
      }

      const hotel = await createOwnHotel(request.db, request.user.id, request.body);

      return reply.code(201).send(toHotelResponse(hotel));
    },
  );

  await fastify.register(hotelScopedRoutes, { prefix: '/:hotelId' });
};
