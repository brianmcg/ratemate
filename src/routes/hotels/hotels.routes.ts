import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from 'typebox';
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
import { sessionAndCsrf } from '@api/openapi.js';
import { roomRoutes } from '@api/routes/rooms/rooms.routes.js';
import { hotelScopeParametersSchema, resolveHotelScope } from '@api/routes/scope.js';
import {
  AdminCannotOwnHotel,
  authenticate,
  errorResponse,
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
export const hotelScopedRoutes: FastifyPluginAsyncTypebox = async (fastify) => {
  fastify.addHook('preHandler', async (request) => {
    request.hotelId = await resolveHotelScope(request);
  });

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Hotels'],
        summary: 'Read a hotel',
        params: hotelScopeParametersSchema,
        response: {
          200: hotelResponseSchema,
          400: errorResponse[400],
          401: errorResponse[401],
          403: errorResponse[403],
          404: errorResponse[404],
          429: errorResponse[429],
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
        tags: ['Hotels'],
        summary: 'Rename a hotel',
        security: sessionAndCsrf,
        params: hotelScopeParametersSchema,
        body: hotelBodySchema,
        response: {
          200: hotelResponseSchema,
          400: errorResponse[400],
          401: errorResponse[401],
          403: errorResponse[403],
          404: errorResponse[404],
          429: errorResponse[429],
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
        tags: ['Hotels'],
        summary: 'Delete a hotel and its rooms',
        security: sessionAndCsrf,
        params: hotelScopeParametersSchema,
        response: {
          // Fastify sends no body for a 204 whatever this says. The strip is
          // upstream behaviour, not this code's, so
          // tests/routes/hotels/hotels.test.ts guards it. The type provider
          // derives the codes reply.code() accepts from this map, so omitting
          // 204 makes reply.code(204) a type error. Type.Null() is the cost of
          // keeping that check. Spec 0005 MUST emit this as an empty response
          // rather than a null body.
          204: Type.Null({ description: 'The hotel is gone, and its rooms with it.' }),
          400: errorResponse[400],
          401: errorResponse[401],
          403: errorResponse[403],
          404: errorResponse[404],
          429: errorResponse[429],
        },
      },
    },
    async (request, reply) => {
      // Cascades the rooms and nulls the owner's hotel_id, so the account
      // survives and may create another.
      await deleteOwnHotel(request.db, request.hotelId);

      return reply.code(204).send(null);
    },
  );
};

// The hotels tree. The collection names no hotel, so it carries no scope hook;
// everything under /:hotelId does.
export const hotelRoutes: FastifyPluginAsyncTypebox = async (fastify) => {
  fastify.addHook('preHandler', authenticate);
  fastify.addHook('preHandler', requireCsrf);

  // The only hotels route with no hotel named, so it carries no scope and needs
  // its own guard. Everything else here is authorized by the subtree hook.
  fastify.get(
    '/',
    {
      preHandler: requireAdmin,
      schema: {
        tags: ['Hotels'],
        summary: 'List every hotel',
        querystring: paginationQuerySchema,
        response: {
          200: hotelListResponseSchema,
          400: errorResponse[400],
          401: errorResponse[401],
          403: errorResponse[403],
          429: errorResponse[429],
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
        tags: ['Hotels'],
        summary: 'Create a hotel for the caller',
        security: sessionAndCsrf,
        description: 'An administrator owns no hotel, and `me` depends on that staying true.',
        body: hotelBodySchema,
        response: {
          201: hotelResponseSchema,
          400: errorResponse[400],
          401: errorResponse[401],
          403: errorResponse[403],
          409: errorResponse[409],
          429: errorResponse[429],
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
