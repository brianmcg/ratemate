import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from 'typebox';
import {
  accountCollectionDocumentSchema,
  accountCollectionQuerySchema,
  accountDocumentSchema,
  toAccountCollectionDocument,
  toAccountDocument,
  userCreateDocumentSchema,
  userParametersSchema,
  userUpdateDocumentSchema,
} from './users.schema.js';
import { createUser, deleteUser, findAllUsers, findUserById, updateUser } from './users.service.js';
import { sessionAndCsrf } from '@api/openapi.js';
import {
  assertCreateDocument,
  assertUpdateDocument,
  authenticate,
  errorResponse,
  MANAGE_ANY_USER,
  noQueryParametersSchema,
  requireCsrf,
  requirePermission,
  paginate,
  selfLink,
  UserNotFound,
} from '@api/utils/index.js';
import { ACCOUNT_TYPE } from 'schemas';

// Not hotel-scoped, so it sits outside the hotels tree with its own guard.
export const userRoutes: FastifyPluginAsyncTypebox = async (fastify) => {
  fastify.addHook('preHandler', authenticate);
  fastify.addHook('preHandler', requirePermission(MANAGE_ANY_USER));
  fastify.addHook('preHandler', requireCsrf);

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Users'],
        summary: 'List accounts, newest first',
        querystring: accountCollectionQuerySchema,
        response: {
          200: accountCollectionDocumentSchema,
          400: errorResponse[400],
          401: errorResponse[401],
          403: errorResponse[403],
          429: errorResponse[429],
          500: errorResponse[500],
        },
      },
    },
    async (request) => {
      const q = request.query['filter[q]'];
      const unassigned = request.query['filter[unassigned]'];
      // One object, read by both halves: the cursor is minted under exactly the
      // filters the query applies. Built apart they could disagree, and a
      // `links.next` would then carry a cursor its own next request refuses.
      const filters = {
        ...(q !== undefined && { q }),
        ...(unassigned !== undefined && { unassigned }),
      };
      const { seek, page } = paginate(request.query, filters);
      const found = await findAllUsers(request.db, seek, filters);
      const { rows, links } = page(found, request.url);

      return toAccountCollectionDocument(rows, links);
    },
  );

  fastify.post(
    '/',
    {
      schema: {
        tags: ['Users'],
        summary: 'Create an account',
        security: sessionAndCsrf,
        querystring: noQueryParametersSchema,
        body: userCreateDocumentSchema,
        response: {
          201: accountDocumentSchema,
          400: errorResponse[400],
          401: errorResponse[401],
          403: errorResponse[403],
          409: errorResponse[409],
          429: errorResponse[429],
          500: errorResponse[500],
        },
      },
    },
    async (request, reply) => {
      assertCreateDocument(request.body.data, ACCOUNT_TYPE);

      const user = await createUser(request.db, request.body.data.attributes);

      return reply
        .code(201)
        .header('location', selfLink(ACCOUNT_TYPE, user.id))
        .send(toAccountDocument(user));
    },
  );

  fastify.get(
    '/:userId',
    {
      schema: {
        tags: ['Users'],
        summary: 'Read an account',
        params: userParametersSchema,
        querystring: noQueryParametersSchema,
        response: {
          200: accountDocumentSchema,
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
      const user = await findUserById(request.db, request.params.userId);

      if (!user) {
        throw new UserNotFound();
      }

      return toAccountDocument(user);
    },
  );

  fastify.patch(
    '/:userId',
    {
      schema: {
        tags: ['Users'],
        summary: 'Edit an account',
        security: sessionAndCsrf,
        params: userParametersSchema,
        querystring: noQueryParametersSchema,
        body: userUpdateDocumentSchema,
        response: {
          200: accountDocumentSchema,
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
      assertUpdateDocument(request.body.data, ACCOUNT_TYPE, request.params.userId);

      const user = await updateUser(
        request.db,
        request.params.userId,
        request.body.data.attributes,
      );

      if (!user) {
        throw new UserNotFound();
      }

      return toAccountDocument(user);
    },
  );

  fastify.delete(
    '/:userId',
    {
      schema: {
        tags: ['Users'],
        summary: 'Delete an account',
        security: sessionAndCsrf,
        params: userParametersSchema,
        querystring: noQueryParametersSchema,
        response: {
          // Fastify sends no body for a 204 whatever this says. The type provider
          // derives the codes reply.code() accepts here, so omitting it is an error.
          204: Type.Null({ description: 'The account is gone, along with any hotel it owned.' }),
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
      const deleted = await deleteUser(request.db, request.params.userId);

      if (!deleted) {
        throw new UserNotFound();
      }

      return reply.code(204).send(null);
    },
  );
};
