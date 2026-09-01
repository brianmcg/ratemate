import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { accountListResponseSchema, toAccountResponse } from './users.schema.js';
import { findAllUsers } from './users.service.js';
import {
  authenticate,
  errorResponse,
  MANAGE_ANY_USER,
  mapPage,
  paginationQuerySchema,
  requirePermission,
} from '@api/utils/index.js';

// Not hotel-scoped, so it sits outside the hotels tree with its own guard.
export const userRoutes: FastifyPluginAsyncTypebox = async (fastify) => {
  fastify.addHook('preHandler', authenticate);
  fastify.addHook('preHandler', requirePermission(MANAGE_ANY_USER));

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Users'],
        summary: 'List every account',
        querystring: paginationQuerySchema,
        response: {
          200: accountListResponseSchema,
          400: errorResponse[400],
          401: errorResponse[401],
          403: errorResponse[403],
          429: errorResponse[429],
          500: errorResponse[500],
        },
      },
    },
    async (request) => {
      const page = await findAllUsers(request.db, request.query);

      return mapPage(page, toAccountResponse);
    },
  );
};
