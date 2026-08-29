import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { type AccountSummary, accountListResponseSchema } from './users.schema.js';
import { findAllUsers } from './users.service.js';
import {
  authenticate,
  errorResponseSchema,
  mapPage,
  paginationQuerySchema,
  requireAdmin,
} from '@api/utils/index.js';

const toAccountResponse = (account: AccountSummary) => ({
  ...account,
  createdAt: account.createdAt.toISOString(),
  updatedAt: account.updatedAt.toISOString(),
});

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
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const page = await findAllUsers(request.db, request.query);

      return mapPage(page, toAccountResponse);
    },
  );
};
