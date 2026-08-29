import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { hotelParametersSchema, roomParametersSchema } from './admin.schema.js';
import { requireHotelExists } from './admin.service.js';
import type { Room } from '@api/db/schema/index.js';
// The room contract MUST NOT differ by who is asking, and these queries are
// already scoped by hotel. Only the source of the hotel id differs: the session
// on the tenant surface, the path here. Sharing them is what stops the two
// drifting apart.
import {
  roomBodySchema,
  roomListQuerySchema,
  roomListResponseSchema,
  roomResponseSchema,
  roomUpdateBodySchema,
} from '@api/routes/rooms/rooms.schema.js';
import {
  createRoom,
  deleteRoom,
  findAllRooms,
  findRoomById,
  updateRoom,
} from '@api/routes/rooms/rooms.service.js';
import { errorResponseSchema, httpError } from '@api/utils/index.js';

const toRoomResponse = (room: Room) => ({
  ...room,
  createdAt: room.createdAt.toISOString(),
  updatedAt: room.updatedAt.toISOString(),
});

// Any hotel's rooms, named in the path rather than derived from the session.
// The guards live on the parent plugin.
export const adminRoomRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.get(
    '/hotels/:hotelId/rooms',
    {
      schema: {
        params: hotelParametersSchema,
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
      await requireHotelExists(request.db, request.params.hotelId);

      const { items, total } = await findAllRooms(
        request.db,
        request.params.hotelId,
        request.query,
      );

      return { items: items.map((room) => toRoomResponse(room)), total };
    },
  );

  fastify.post(
    '/hotels/:hotelId/rooms',
    {
      schema: {
        params: hotelParametersSchema,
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
      await requireHotelExists(request.db, request.params.hotelId);

      const room = await createRoom(request.db, request.params.hotelId, request.body);

      return reply.code(201).send(toRoomResponse(room));
    },
  );

  fastify.get(
    '/hotels/:hotelId/rooms/:id',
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
      // Scoped by the hotel in the path, so a room in another hotel is not
      // found rather than edited through the wrong one.
      const room = await findRoomById(request.db, request.params.hotelId, request.params.id);

      if (!room) {
        throw httpError(404, 'Room not found');
      }

      return toRoomResponse(room);
    },
  );

  fastify.patch(
    '/hotels/:hotelId/rooms/:id',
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
      const room = await updateRoom(
        request.db,
        request.params.hotelId,
        request.params.id,
        request.body,
      );

      if (!room) {
        throw httpError(404, 'Room not found');
      }

      return toRoomResponse(room);
    },
  );

  fastify.delete(
    '/hotels/:hotelId/rooms/:id',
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
      const room = await deleteRoom(request.db, request.params.hotelId, request.params.id);

      if (!room) {
        throw httpError(404, 'Room not found');
      }

      return reply.code(204).send();
    },
  );
};
