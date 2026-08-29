import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyRequest } from 'fastify';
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
import {
  authenticate,
  errorResponseSchema,
  httpError,
  requireCsrf,
  requireHotel,
} from '@api/utils/index.js';

// Which hotel a request operates on. This is the ONLY thing that differs
// between the tenant surface and the operator's, so it is the only thing
// parameterised. Everything below is shared.
export type ResolveHotelScope = (request: FastifyRequest) => Promise<string>;

// Scope from identity. There is no path segment to read and no setter on the
// getter, so this cannot be influenced by the caller.
export const scopeFromSession: ResolveHotelScope = async (request) => request.hotelId;

// One definition, mounted twice. A second mount is a prefix and a resolver, not
// a second copy of five handlers.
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

// The tenant mount: the caller's own hotel, with its own guards. The operator's
// mount lives in routes/admin and supplies a different resolver.
export const tenantRoomRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.addHook('preHandler', authenticate);
  fastify.addHook('preHandler', requireHotel);
  fastify.addHook('preHandler', requireCsrf);

  await fastify.register(roomRoutes(scopeFromSession));
};
