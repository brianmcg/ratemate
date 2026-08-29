import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  hotelBodySchema,
  hotelListQuerySchema,
  hotelListResponseSchema,
  hotelParametersSchema,
  hotelResponseSchema,
  roomParametersSchema,
  userListResponseSchema,
} from './admin.schema.js';
import {
  type AccountSummary,
  deleteHotel,
  findAllHotels,
  findAllUsers,
  findHotel,
  renameHotel,
  requireHotelExists,
} from './admin.service.js';
import type { Hotel, Room } from '@api/db/schema/index.js';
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
import {
  authenticate,
  errorResponseSchema,
  httpError,
  requireAdmin,
  requireCsrf,
} from '@api/utils/index.js';

const toRoomResponse = (room: Room) => ({
  ...room,
  createdAt: room.createdAt.toISOString(),
  updatedAt: room.updatedAt.toISOString(),
});

const toAccountResponse = (account: AccountSummary) => ({
  ...account,
  createdAt: account.createdAt.toISOString(),
  updatedAt: account.updatedAt.toISOString(),
});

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

  fastify.get(
    '/users',
    {
      schema: {
        querystring: hotelListQuerySchema,
        response: {
          200: userListResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const { items, total } = await findAllUsers(request.db, request.query);

      return { items: items.map((account) => toAccountResponse(account)), total };
    },
  );
};
