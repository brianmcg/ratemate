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
  canonicalFilters,
  collectionLinks,
  decodeCursor,
  errorResponse,
  MANAGE_ANY_USER,
  requireCsrf,
  requirePermission,
  selfLink,
  takePage,
  UserNotFound,
} from '@api/utils/index.js';
import { ACCOUNT_TYPE, PAGE_SIZE_DEFAULT } from 'schemas';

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
      const size = request.query['page[size]'] ?? PAGE_SIZE_DEFAULT;
      const cursor = request.query['page[cursor]'];
      const name = request.query['filter[name]'];
      const email = request.query['filter[email]'];
      const role = request.query['filter[role]'];
      const filters = canonicalFilters({ name, email, role });
      const rows = await findAllUsers(
        request.db,
        {
          limit: size + 1,
          ...(cursor !== undefined && { after: decodeCursor(cursor, filters) }),
        },
        {
          ...(name !== undefined && { name }),
          ...(email !== undefined && { email }),
          // The schema already refused anything that is not a role, so the
          // split needs no second check.
          ...(role !== undefined && { roles: role.split(',') }),
        },
      );
      const { rows: page, next } = takePage(rows, size, filters);

      return toAccountCollectionDocument(page, collectionLinks(request.url, next));
    },
  );

  fastify.post(
    '/',
    {
      schema: {
        tags: ['Users'],
        summary: 'Create an account',
        security: sessionAndCsrf,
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
