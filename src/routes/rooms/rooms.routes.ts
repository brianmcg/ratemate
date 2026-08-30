import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from 'typebox';
import {
  roomBodySchema,
  roomListResponseSchema,
  roomParametersSchema,
  roomResponseSchema,
  roomUpdateBodySchema,
  toRoomResponse,
} from './rooms.schema.js';
import { createRoom, deleteRoom, findAllRooms, findRoomById, updateRoom } from './rooms.service.js';
import { hotelScopeParametersSchema } from '@api/routes/scope.js';
import {
  errorResponseSchema,
  mapPage,
  paginationQuerySchema,
  RoomNotFound,
} from '@api/utils/index.js';

// `request.hotelId` is whatever the subtree's scope hook authorized, so these
// handlers serve a tenant and the operator without knowing which is calling.
export const roomRoutes: FastifyPluginAsyncTypebox = async (fastify) => {
  fastify.get(
    '/',
    {
      schema: {
        params: hotelScopeParametersSchema,
        querystring: paginationQuerySchema,
        response: {
          200: roomListResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const page = await findAllRooms(request.db, request.hotelId, request.query);

      return mapPage(page, toRoomResponse);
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
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
          409: errorResponseSchema,
          429: errorResponseSchema,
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
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request) => {
      // Scoped in the query, not checked after the fetch: a room outside the
      // scope is not found rather than found and then rejected.
      const room = await findRoomById(request.db, request.hotelId, request.params.id);

      if (!room) {
        throw new RoomNotFound();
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
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
          409: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const room = await updateRoom(request.db, request.hotelId, request.params.id, request.body);

      if (!room) {
        throw new RoomNotFound();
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
          // Fastify sends no body for a 204 whatever this says. The type provider
          // derives the codes reply.code() accepts here, so omitting it is an error.
          204: Type.Null(),
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const room = await deleteRoom(request.db, request.hotelId, request.params.id);

      if (!room) {
        throw new RoomNotFound();
      }

      return reply.code(204).send(null);
    },
  );
};
