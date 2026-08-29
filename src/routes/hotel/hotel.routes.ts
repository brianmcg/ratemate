import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { hotelBodySchema, hotelResponseSchema } from './hotel.schema.js';
import { createOwnHotel, deleteOwnHotel, findHotelById, renameOwnHotel } from './hotel.service.js';
import type { Hotel } from '@api/db/schema/index.js';
import {
  authenticate,
  errorResponseSchema,
  httpError,
  requireCsrf,
  requireHotel,
} from '@api/utils/index.js';

const toHotelResponse = (hotel: Hotel) => ({
  ...hotel,
  createdAt: hotel.createdAt.toISOString(),
  updatedAt: hotel.updatedAt.toISOString(),
});

// The caller's own hotel, addressed with no id in the path. There is nothing
// here for a caller to name, so there is nothing to get wrong.
export const ownHotelRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.post(
    '/',
    {
      // No requireHotel: this is the one route for a caller who has none.
      preHandler: [authenticate, requireCsrf],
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
      const hotel = await createOwnHotel(request.db, request.user.id, request.body);

      return reply.code(201).send(toHotelResponse(hotel));
    },
  );

  fastify.get(
    '/',
    {
      preHandler: [authenticate, requireHotel],
      schema: {
        response: {
          200: hotelResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request) => {
      // A getter over the session's identity, with no setter. It cannot come
      // from input, so this can only ever read the caller's own hotel.
      const hotel = await findHotelById(request.db, request.hotelId);

      if (!hotel) {
        // The row is gone but the account still points at it.
        throw httpError(404, 'Hotel not found');
      }

      return toHotelResponse(hotel);
    },
  );

  fastify.patch(
    '/',
    {
      preHandler: [authenticate, requireHotel, requireCsrf],
      schema: {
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
        throw httpError(404, 'Hotel not found');
      }

      return toHotelResponse(hotel);
    },
  );

  fastify.delete(
    '/',
    {
      preHandler: [authenticate, requireHotel, requireCsrf],
      schema: {
        response: {
          204: z.void(),
          401: errorResponseSchema,
          403: errorResponseSchema,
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
