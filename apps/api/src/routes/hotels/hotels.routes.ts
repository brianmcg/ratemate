import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from 'typebox';
import {
  hotelCollectionDocumentSchema,
  hotelCollectionQuerySchema,
  hotelCreateDocumentSchema,
  hotelDocumentSchema,
  hotelQuerySchema,
  hotelUpdateDocumentSchema,
  toHotelBody,
  toHotelCollectionDocument,
  toHotelDocument,
} from './hotels.schema.js';
import {
  createHotelForOwner,
  deleteOwnHotel,
  findAllHotels,
  findHotelById,
  updateHotel,
} from './hotels.service.js';
import { sessionAndCsrf } from '@api/openapi.js';
import { hotelScopeParametersSchema, resolveHotelScope } from '@api/routes/scope.js';
import { HOTEL_TYPE, PAGE_SIZE_DEFAULT } from 'schemas';
import {
  assertCreateDocument,
  assertUpdateDocument,
  authenticate,
  canonicalFilters,
  collectionLinks,
  decodeCursor,
  errorResponse,
  hasPermission,
  noQueryParametersSchema,
  HotelNotFound,
  MANAGE_ANY_HOTEL,
  OwnerRequired,
  PermissionRequired,
  requirePermission,
  requireCsrf,
  selfLink,
  takePage,
} from '@api/utils/index.js';

// The scope hook is registered once here, so a route added beneath it inherits
// authorization rather than remembering it.
export const hotelScopedRoutes: FastifyPluginAsyncTypebox = async (fastify) => {
  fastify.addHook('preHandler', async (request) => {
    request.hotelId = await resolveHotelScope(request);
  });

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Hotels'],
        summary: 'Read a hotel',
        params: hotelScopeParametersSchema,
        querystring: hotelQuerySchema,
        response: {
          200: hotelDocumentSchema,
          400: errorResponse[400],
          401: errorResponse[401],
          403: errorResponse[403],
          404: errorResponse[404],
          429: errorResponse[429],
          500: errorResponse[500],
        },
      },
    },
    async (request) => {
      const { include } = request.query;
      // The scope hook already read this row when the path named a uuid, but it
      // expanded nothing, so any include at all is read afresh. Keyed on the
      // absence of an include rather than on `!== 'owner'`: a second member of
      // HOTEL_INCLUDES would otherwise be served this row, which does not carry it.
      const cached = include === undefined ? request.resolvedHotel : undefined;
      const hotel = cached ?? (await findHotelById(request.db, request.hotelId, include));

      if (!hotel) {
        throw new HotelNotFound();
      }

      return toHotelDocument(hotel);
    },
  );

  fastify.patch(
    '/',
    {
      schema: {
        tags: ['Hotels'],
        summary: 'Rename a hotel, or reassign its owner',
        description: 'ownerId MAY be set only by a caller with MANAGE_ANY_HOTEL.',
        security: sessionAndCsrf,
        params: hotelScopeParametersSchema,
        querystring: noQueryParametersSchema,
        body: hotelUpdateDocumentSchema,
        response: {
          200: hotelDocumentSchema,
          400: errorResponse[400],
          401: errorResponse[401],
          403: errorResponse[403],
          404: errorResponse[404],
          409: errorResponse[409],
          429: errorResponse[429],
          500: errorResponse[500],
        },
      },
    },
    async (request) => {
      assertUpdateDocument(request.body.data, HOTEL_TYPE, request.hotelId);

      const body = toHotelBody(request.body.data);

      if (body.ownerId !== undefined && !hasPermission(request, MANAGE_ANY_HOTEL)) {
        throw new PermissionRequired();
      }

      const hotel = await updateHotel(request.db, request.hotelId, body);

      if (!hotel) {
        throw new HotelNotFound();
      }

      return toHotelDocument(hotel);
    },
  );

  fastify.delete(
    '/',
    {
      schema: {
        tags: ['Hotels'],
        summary: 'Delete a hotel',
        security: sessionAndCsrf,
        params: hotelScopeParametersSchema,
        querystring: noQueryParametersSchema,
        response: {
          // Fastify sends no body for a 204 whatever this says. The type provider
          // derives the codes reply.code() accepts here, so omitting it is an error.
          204: Type.Null({ description: 'The hotel is gone.' }),
          400: errorResponse[400],
          401: errorResponse[401],
          403: errorResponse[403],
          404: errorResponse[404],
          429: errorResponse[429],
          500: errorResponse[500],
        },
      },
    },
    async (request, reply) => {
      // The FK runs from hotels to users, not the other way, so this touches
      // no user row: the owner's account survives untouched.
      await deleteOwnHotel(request.db, request.hotelId);

      return reply.code(204).send(null);
    },
  );
};

// The collection names no hotel, so it carries no scope hook. Everything under
// /:hotelId does.
export const hotelRoutes: FastifyPluginAsyncTypebox = async (fastify) => {
  fastify.addHook('preHandler', authenticate);
  fastify.addHook('preHandler', requireCsrf);

  // The only hotels route naming no hotel, so it has no resolver to defer to.
  fastify.get(
    '/',
    {
      preHandler: requirePermission(MANAGE_ANY_HOTEL),
      schema: {
        tags: ['Hotels'],
        summary: 'List hotels, newest first',
        querystring: hotelCollectionQuerySchema,
        response: {
          200: hotelCollectionDocumentSchema,
          400: errorResponse[400],
          401: errorResponse[401],
          403: errorResponse[403],
          429: errorResponse[429],
          500: errorResponse[500],
        },
      },
    },
    async (request) => {
      const size = request.query['page[size]'] ?? PAGE_SIZE_DEFAULT;
      const cursor = request.query['page[cursor]'];
      const name = request.query['filter[name]'];
      // The cursor carries these, so one minted under different filters is
      // refused rather than seeked into a different result set.
      const filters = canonicalFilters({ name });
      const rows = await findAllHotels(
        request.db,
        request.query.include,
        {
          limit: size + 1,
          ...(cursor !== undefined && { after: decodeCursor(cursor, filters) }),
        },
        { ...(name !== undefined && { name }) },
      );
      const { rows: page, next } = takePage(rows, size, filters);

      return toHotelCollectionDocument(page, collectionLinks(request.url, next));
    },
  );

  fastify.post(
    '/',
    {
      schema: {
        tags: ['Hotels'],
        summary: 'Create a hotel',
        security: sessionAndCsrf,
        description:
          'A caller with no hotel creates their own. A caller with MANAGE_ANY_HOTEL instead' +
          ' MUST supply ownerId, creating a hotel for that account.',
        querystring: noQueryParametersSchema,
        body: hotelCreateDocumentSchema,
        response: {
          201: hotelDocumentSchema,
          400: errorResponse[400],
          401: errorResponse[401],
          403: errorResponse[403],
          404: errorResponse[404],
          409: errorResponse[409],
          429: errorResponse[429],
          500: errorResponse[500],
        },
      },
    },
    async (request, reply) => {
      assertCreateDocument(request.body.data, HOTEL_TYPE);

      const body = toHotelBody(request.body.data);
      // The specification requires a Location naming what was created, so the
      // send is one path rather than one per branch.
      const created = async (ownerId: string) => {
        const hotel = await createHotelForOwner(request.db, ownerId, body);

        return reply
          .code(201)
          .header('location', selfLink(HOTEL_TYPE, hotel.id))
          .send(toHotelDocument(hotel));
      };

      if (hasPermission(request, MANAGE_ANY_HOTEL)) {
        if (body.ownerId === undefined) {
          throw new OwnerRequired();
        }

        return created(body.ownerId);
      }

      if (body.ownerId !== undefined) {
        throw new PermissionRequired();
      }

      return created(request.user.id);
    },
  );

  await fastify.register(hotelScopedRoutes, { prefix: '/:hotelId' });
};
