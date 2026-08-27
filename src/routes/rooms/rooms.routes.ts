import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  idParametersSchema,
  notFoundResponseSchema,
  roomBodySchema,
  roomListQuerySchema,
  roomResponseSchema,
  roomUpdateBodySchema,
} from './rooms.schema';
import { createRoom, deleteRoom, findAllRooms, findRoomById, updateRoom } from './rooms.service';

export const roomRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.get(
    '/',
    {
      schema: {
        querystring: roomListQuerySchema,
        response: { 200: z.array(roomResponseSchema) },
      },
    },
    async (request) => findAllRooms(request.db, request.query),
  );

  fastify.get(
    '/:id',
    {
      schema: {
        params: idParametersSchema,
        response: { 200: roomResponseSchema, 404: notFoundResponseSchema },
      },
    },
    async (request, reply) => {
      const room = await findRoomById(request.db, request.params.id);

      if (!room) {
        return reply.code(404).send({ error: 'Room not found' });
      }

      return room;
    },
  );

  fastify.post(
    '/',
    { schema: { body: roomBodySchema, response: { 201: roomResponseSchema } } },
    async (request, reply) => {
      const room = await createRoom(request.db, request.body);

      return reply.code(201).send(room);
    },
  );

  fastify.patch(
    '/:id',
    {
      schema: {
        params: idParametersSchema,
        body: roomUpdateBodySchema,
        response: { 200: roomResponseSchema, 404: notFoundResponseSchema },
      },
    },
    async (request, reply) => {
      const room = await updateRoom(request.db, request.params.id, request.body);

      if (!room) {
        return reply.code(404).send({ error: 'Room not found' });
      }

      return room;
    },
  );

  fastify.delete(
    '/:id',
    {
      schema: {
        params: idParametersSchema,
        response: { 204: z.void(), 404: notFoundResponseSchema },
      },
    },
    async (request, reply) => {
      const room = await deleteRoom(request.db, request.params.id);

      if (!room) {
        return reply.code(404).send({ error: 'Room not found' });
      }

      return reply.code(204).send();
    },
  );
};
