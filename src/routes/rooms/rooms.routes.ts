import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  roomBodySchema,
  roomListQuerySchema,
  roomListResponseSchema,
  roomParametersSchema,
  roomResponseSchema,
  roomUpdateBodySchema,
  toRoomResponse,
} from './rooms.schema.js';
import { createRoom, deleteRoom, findAllRooms, findRoomById, updateRoom } from './rooms.service.js';
import { hotelScopeParametersSchema } from '@api/routes/scope.js';
import { errorResponseSchema, httpError } from '@api/utils/index.js';

// Mounted once, beneath the hotel subtree. `request.hotelId` is whichever hotel
// that subtree's scope hook resolved and authorized, so these handlers serve a
// tenant and the operator without knowing which is calling.
export const roomRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.get(
    '/',
    {
      schema: {
        params: hotelScopeParametersSchema,
        querystring: roomListQuerySchema,
        response: {
          200: roomListResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const { items, total } = await findAllRooms(request.db, request.hotelId, request.query);

      return { items: items.map((room) => toRoomResponse(room)), total };
    },
  );

  fastify.post(
    '/',
    {
      schema: {
        params: hotelScopeParametersSchema,
        body: roomBodySchema,
        response: {
          201: roomResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const room = await createRoom(request.db, request.hotelId, request.body);

      return reply.code(201).send(toRoomResponse(room));
    },
  );

  fastify.get(
    '/:id',
    {
      schema: {
        params: roomParametersSchema,
        response: {
          200: roomResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      // Scoped in the query, not checked after the fetch: a room outside the
      // scope is not found rather than found and then rejected.
      const room = await findRoomById(request.db, request.hotelId, request.params.id);

      if (!room) {
        throw httpError(404, 'Room not found');
      }

      return toRoomResponse(room);
    },
  );

  fastify.patch(
    '/:id',
    {
      schema: {
        params: roomParametersSchema,
        body: roomUpdateBodySchema,
        response: {
          200: roomResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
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
      schema: {
        params: roomParametersSchema,
        response: {
          204: z.void(),
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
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
