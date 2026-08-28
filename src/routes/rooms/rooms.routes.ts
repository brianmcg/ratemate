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
import { errorResponseSchema, httpError } from '@api/utils/index.js';
import type { Room } from '@api/db/schema/index.js';

// Drizzle hands timestamps back as Date objects, but the wire carries ISO
// strings. Converting here keeps the response contract honest without pushing
// a presentation concern down into the service layer.
const toRoomResponse = (room: Room) => ({
  ...room,
  createdAt: room.createdAt.toISOString(),
  updatedAt: room.updatedAt.toISOString(),
});

export const roomRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.get(
    '/',
    {
      schema: {
        querystring: roomListQuerySchema,
        response: { 200: roomListResponseSchema },
      },
    },
    async (request) => {
      const { items, total } = await findAllRooms(request.db, request.query);

      return { items: items.map((room) => toRoomResponse(room)), total };
    },
  );

  fastify.get(
    '/:id',
    {
      schema: {
        params: idParametersSchema,
        response: { 200: roomResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request) => {
      const room = await findRoomById(request.db, request.params.id);

      if (!room) {
        throw httpError(404, 'Room not found');
      }

      return toRoomResponse(room);
    },
  );

  fastify.post(
    '/',
    {
      schema: {
        body: roomBodySchema,
        response: { 201: roomResponseSchema, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const room = await createRoom(request.db, request.body);

      return reply.code(201).send(toRoomResponse(room));
    },
  );

  fastify.patch(
    '/:id',
    {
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
      const room = await updateRoom(request.db, request.params.id, request.body);

      if (!room) {
        throw httpError(404, 'Room not found');
      }

      return toRoomResponse(room);
    },
  );

  fastify.delete(
    '/:id',
    {
      schema: {
        params: idParametersSchema,
        response: { 204: z.void(), 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const room = await deleteRoom(request.db, request.params.id);

      if (!room) {
        throw httpError(404, 'Room not found');
      }

      return reply.code(204).send();
    },
  );
};
