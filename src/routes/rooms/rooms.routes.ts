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
import { sessionAndCsrf } from '@api/openapi.js';
import { hotelScopeParametersSchema } from '@api/routes/scope.js';
import { errorResponse, mapPage, paginationQuerySchema, RoomNotFound } from '@api/utils/index.js';

// Mounted once, beneath the hotel subtree. `request.hotelId` is whichever hotel
// that subtree's scope hook resolved and authorized, so these handlers serve a
// tenant and the operator without knowing which is calling.
export const roomRoutes: FastifyPluginAsyncTypebox = async (fastify) => {
  fastify.get(
    '/',
    {
      schema: {
        tags: ['Rooms'],
        summary: 'List the rooms of a hotel',
        params: hotelScopeParametersSchema,
        querystring: paginationQuerySchema,
        response: {
          200: roomListResponseSchema,
          400: errorResponse[400],
          401: errorResponse[401],
          403: errorResponse[403],
          404: errorResponse[404],
          429: errorResponse[429],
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
        tags: ['Rooms'],
        summary: 'Add a room',
        security: sessionAndCsrf,
        params: hotelScopeParametersSchema,
        body: roomBodySchema,
        response: {
          201: roomResponseSchema,
          400: errorResponse[400],
          401: errorResponse[401],
          403: errorResponse[403],
          404: errorResponse[404],
          409: errorResponse[409],
          429: errorResponse[429],
        },
      },
    },
    async (request, reply) => {
      const room = await createRoom(request.db, request.hotelId, request.body);

      return reply.code(201).send(toRoomResponse(room));
    },
  );

  fastify.get(
    '/:roomId',
    {
      schema: {
        tags: ['Rooms'],
        summary: 'Read a room',
        params: roomParametersSchema,
        response: {
          200: roomResponseSchema,
          400: errorResponse[400],
          401: errorResponse[401],
          403: errorResponse[403],
          404: errorResponse[404],
          429: errorResponse[429],
        },
      },
    },
    async (request) => {
      // Scoped in the query, not checked after the fetch: a room outside the
      // scope is not found rather than found and then rejected.
      const room = await findRoomById(request.db, request.hotelId, request.params.roomId);

      if (!room) {
        throw new RoomNotFound();
      }

      return toRoomResponse(room);
    },
  );

  fastify.patch(
    '/:roomId',
    {
      schema: {
        tags: ['Rooms'],
        summary: 'Update a room',
        security: sessionAndCsrf,
        params: roomParametersSchema,
        body: roomUpdateBodySchema,
        response: {
          200: roomResponseSchema,
          400: errorResponse[400],
          401: errorResponse[401],
          403: errorResponse[403],
          404: errorResponse[404],
          409: errorResponse[409],
          429: errorResponse[429],
        },
      },
    },
    async (request) => {
      const room = await updateRoom(
        request.db,
        request.hotelId,
        request.params.roomId,
        request.body,
      );

      if (!room) {
        throw new RoomNotFound();
      }

      return toRoomResponse(room);
    },
  );

  fastify.delete(
    '/:roomId',
    {
      schema: {
        tags: ['Rooms'],
        summary: 'Delete a room',
        security: sessionAndCsrf,
        params: roomParametersSchema,
        response: {
          // Fastify sends no body for a 204 whatever this says. The strip is
          // upstream behaviour, not this code's, so
          // tests/routes/rooms/rooms.test.ts guards it. The type provider
          // derives the codes reply.code() accepts from this map, so omitting
          // 204 makes reply.code(204) a type error. Type.Null() is the cost of
          // keeping that check. Spec 0005 MUST emit this as an empty response
          // rather than a null body.
          204: Type.Null({ description: 'The room is gone.' }),
          400: errorResponse[400],
          401: errorResponse[401],
          403: errorResponse[403],
          404: errorResponse[404],
          429: errorResponse[429],
        },
      },
    },
    async (request, reply) => {
      const room = await deleteRoom(request.db, request.hotelId, request.params.roomId);

      if (!room) {
        throw new RoomNotFound();
      }

      return reply.code(204).send(null);
    },
  );
};
