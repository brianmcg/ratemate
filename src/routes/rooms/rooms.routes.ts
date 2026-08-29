import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  idParametersSchema,
  roomBodySchema,
  roomListQuerySchema,
  roomListResponseSchema,
  roomResponseSchema,
  roomUpdateBodySchema,
} from './rooms.schema.js';
import { createRoom, deleteRoom, findAllRooms, findRoomById, updateRoom } from './rooms.service.js';
import {
  authenticate,
  errorResponseSchema,
  httpError,
  requireCsrf,
  requireHotel,
} from '@api/utils/index.js';
import type { Room } from '@api/db/schema/index.js';

// Drizzle returns Date; the wire carries ISO strings. Converted here to keep
// presentation out of the service.
const toRoomResponse = (room: Room) => ({
  ...room,
  createdAt: room.createdAt.toISOString(),
  updatedAt: room.updatedAt.toISOString(),
});

export const roomRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.get(
    '/',
    {
      preHandler: [authenticate, requireHotel],
      schema: {
        querystring: roomListQuerySchema,
        response: { 200: roomListResponseSchema },
      },
    },
    async (request) => {
      const { items, total } = await findAllRooms(request.db, request.hotelId, request.query);

      return { items: items.map((room) => toRoomResponse(room)), total };
    },
  );

  fastify.get(
    '/:id',
    {
      preHandler: [authenticate, requireHotel],
      schema: {
        params: idParametersSchema,
        response: { 200: roomResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request) => {
      const room = await findRoomById(request.db, request.hotelId, request.params.id);

      if (!room) {
        throw httpError(404, 'Room not found');
      }

      return toRoomResponse(room);
    },
  );

  fastify.post(
    '/',
    {
      preHandler: [authenticate, requireHotel, requireCsrf],
      schema: {
        body: roomBodySchema,
        response: {
          201: roomResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const room = await createRoom(request.db, request.hotelId, request.body);

      return reply.code(201).send(toRoomResponse(room));
    },
  );

  fastify.patch(
    '/:id',
    {
      preHandler: [authenticate, requireHotel, requireCsrf],
      schema: {
        params: idParametersSchema,
        body: roomUpdateBodySchema,
        response: {
          200: roomResponseSchema,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const room = await updateRoom(request.db, request.hotelId, request.params.id, request.body);

      if (!room) {
        throw httpError(404, 'Room not found');
      }

      return toRoomResponse(room);
    },
  );

  fastify.delete(
    '/:id',
    {
      preHandler: [authenticate, requireHotel, requireCsrf],
      schema: {
        params: idParametersSchema,
        response: { 204: z.void(), 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const room = await deleteRoom(request.db, request.hotelId, request.params.id);

      if (!room) {
        throw httpError(404, 'Room not found');
      }

      return reply.code(204).send();
    },
  );
};
