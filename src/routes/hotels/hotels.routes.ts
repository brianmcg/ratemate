import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  hotelBodySchema,
  hotelListQuerySchema,
  hotelListResponseSchema,
  hotelResponseSchema,
  hotelUpdateBodySchema,
  idParametersSchema,
} from './hotels.schema.js';
import {
  createHotel,
  deleteHotel,
  findAllHotels,
  findHotelById,
  updateHotel,
} from './hotels.service.js';
import { errorResponseSchema, httpError } from '@api/utils/index.js';
import type { Hotel } from '@api/db/schema/index.js';

// Drizzle returns Date; the wire carries ISO strings. Converted here to keep
// presentation out of the service.
const toHotelResponse = (hotel: Hotel) => ({
  ...hotel,
  createdAt: hotel.createdAt.toISOString(),
  updatedAt: hotel.updatedAt.toISOString(),
});

export const hotelRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.get(
    '/',
    {
      schema: {
        querystring: hotelListQuerySchema,
        response: { 200: hotelListResponseSchema },
      },
    },
    async (request) => {
      const { items, total } = await findAllHotels(request.db, request.query);

      return { items: items.map((hotel) => toHotelResponse(hotel)), total };
    },
  );

  fastify.get(
    '/:id',
    {
      schema: {
        params: idParametersSchema,
        response: { 200: hotelResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request) => {
      const hotel = await findHotelById(request.db, request.params.id);

      if (!hotel) {
        throw httpError(404, 'Hotel not found');
      }

      return toHotelResponse(hotel);
    },
  );

  fastify.post(
    '/',
    {
      schema: {
        body: hotelBodySchema,
        response: { 201: hotelResponseSchema },
      },
    },
    async (request, reply) => {
      const hotel = await createHotel(request.db, request.body);

      return reply.code(201).send(toHotelResponse(hotel));
    },
  );

  fastify.patch(
    '/:id',
    {
      schema: {
        params: idParametersSchema,
        body: hotelUpdateBodySchema,
        response: { 200: hotelResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request) => {
      const hotel = await updateHotel(request.db, request.params.id, request.body);

      if (!hotel) {
        throw httpError(404, 'Hotel not found');
      }

      return toHotelResponse(hotel);
    },
  );

  fastify.delete(
    '/:id',
    {
      schema: {
        params: idParametersSchema,
        response: { 204: z.void(), 404: errorResponseSchema, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const hotel = await deleteHotel(request.db, request.params.id);

      if (!hotel) {
        throw httpError(404, 'Hotel not found');
      }

      return reply.code(204).send();
    },
  );
};
