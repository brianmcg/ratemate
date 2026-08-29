import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  roomBodySchema,
  roomCollectionParametersSchema,
  roomListQuerySchema,
  roomListResponseSchema,
  roomParametersSchema,
  roomResponseSchema,
  roomUpdateBodySchema,
  toRoomResponse,
} from './rooms.schema.js';
import { createRoom, deleteRoom, findAllRooms, findRoomById, updateRoom } from './rooms.service.js';
import type { ResolveHotelScope } from '@api/routes/scope.js';
import { errorResponseSchema, httpError } from '@api/utils/index.js';

// One definition. Every mount is a prefix and a resolver, never a second copy
// of these five handlers.
export const roomRoutes = (resolveScope: ResolveHotelScope): FastifyPluginAsyncZod =>
  async function (fastify) {
    fastify.get(
      '/',
      {
        schema: {
          params: roomCollectionParametersSchema,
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
        const { items, total } = await findAllRooms(
          request.db,
          await resolveScope(request),
          request.query,
        );

        return { items: items.map((room) => toRoomResponse(room)), total };
      },
    );

    fastify.post(
      '/',
      {
        schema: {
          params: roomCollectionParametersSchema,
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
        const room = await createRoom(request.db, await resolveScope(request), request.body);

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
        const room = await findRoomById(request.db, await resolveScope(request), request.params.id);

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
        const room = await updateRoom(
          request.db,
          await resolveScope(request),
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
        const room = await deleteRoom(request.db, await resolveScope(request), request.params.id);

        if (!room) {
          throw httpError(404, 'Room not found');
        }

        return reply.code(204).send();
      },
    );
  };
