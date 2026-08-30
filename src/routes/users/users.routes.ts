import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { accountListResponseSchema, toAccountResponse } from './users.schema.js';
import { findAllUsers } from './users.service.js';
import {
  authenticate,
  errorResponseSchema,
  mapPage,
  paginationQuerySchema,
  requireAdmin,
} from '@api/utils/index.js';

// The account list, which only the operator may see. It is not hotel-scoped, so
// it sits outside the hotels tree with its own guard.
export const userRoutes: FastifyPluginAsyncTypebox = async (fastify) => {
  fastify.addHook('preHandler', authenticate);
  fastify.addHook('preHandler', requireAdmin);

  fastify.get(
    '/',
    {
      schema: {
        querystring: paginationQuerySchema,
        response: {
          200: accountListResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const page = await findAllUsers(request.db, request.query);

      return mapPage(page, toAccountResponse);
    },
  );
};
