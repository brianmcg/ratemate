import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  hotelBodySchema,
  hotelListQuerySchema,
  hotelListResponseSchema,
  hotelParametersSchema,
  hotelResponseSchema,
} from './admin.schema.js';
import { deleteHotel, findAllHotels, findHotel, renameHotel } from './admin.service.js';
import type { Hotel } from '@api/db/schema/index.js';
import {
  authenticate,
  errorResponseSchema,
  httpError,
  requireAdmin,
  requireCsrf,
} from '@api/utils/index.js';

const toHotelResponse = (hotel: Hotel) => ({
  ...hotel,
  createdAt: hotel.createdAt.toISOString(),
  updatedAt: hotel.updatedAt.toISOString(),
});

// The operator's surface. Every route here is unscoped, which is exactly why
// the guards are hooks on the plugin rather than options on each route: a
// route added later inherits them instead of needing to remember them.
//
// There is deliberately no POST. A hotel created here would have no owner, a
// state nothing else in the model produces. Hotels are created by the account
// that will own them.
export const adminRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.addHook('preHandler', authenticate);
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', requireCsrf);

  fastify.get(
    '/hotels',
    {
      schema: {
        querystring: hotelListQuerySchema,
        response: {
          200: hotelListResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const { items, total } = await findAllHotels(request.db, request.query);

      return { items: items.map((hotel) => toHotelResponse(hotel)), total };
    },
  );

  fastify.get(
    '/hotels/:hotelId',
    {
      schema: {
        params: hotelParametersSchema,
        response: {
          200: hotelResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const hotel = await findHotel(request.db, request.params.hotelId);

      if (!hotel) {
        throw httpError(404, 'Hotel not found');
      }

      return toHotelResponse(hotel);
    },
  );

  fastify.patch(
    '/hotels/:hotelId',
    {
      schema: {
        params: hotelParametersSchema,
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
      const hotel = await renameHotel(request.db, request.params.hotelId, request.body);

      if (!hotel) {
        throw httpError(404, 'Hotel not found');
      }

      return toHotelResponse(hotel);
    },
  );

  fastify.delete(
    '/hotels/:hotelId',
    {
      schema: {
        params: hotelParametersSchema,
        response: {
          204: z.void(),
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const hotel = await deleteHotel(request.db, request.params.hotelId);

      if (!hotel) {
        throw httpError(404, 'Hotel not found');
      }

      return reply.code(204).send();
    },
  );
};
