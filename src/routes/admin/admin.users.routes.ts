import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { userListResponseSchema } from './admin.schema.js';
import { type AccountSummary, findAllUsers } from './admin.service.js';
import { errorResponseSchema, paginationQuerySchema } from '@api/utils/index.js';

const toAccountResponse = (account: AccountSummary) => ({
  ...account,
  createdAt: account.createdAt.toISOString(),
  updatedAt: account.updatedAt.toISOString(),
});

// The guards live on the parent plugin.
export const adminUserRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.get(
    '/users',
    {
      schema: {
        querystring: paginationQuerySchema,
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
