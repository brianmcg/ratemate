import {
  type FastifyPluginAsyncZod,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import { type AccountSummary, accountListResponseSchema } from './users.schema.js';
import { findAllUsers } from './users.service.js';
import {
  authenticate,
  errorResponseSchemaZod,
  mapPage,
  paginationQuerySchemaZod,
  requireAdmin,
} from '@api/utils/index.js';

const toAccountResponse = (account: AccountSummary) => ({
  ...account,
  createdAt: account.createdAt.toISOString(),
  updatedAt: account.updatedAt.toISOString(),
});

// The account list, which only the operator may see. It is not hotel-scoped, so
// it sits outside the hotels tree with its own guard.
export const userRoutes: FastifyPluginAsyncZod = async (fastify) => {
  // Zod, set here rather than on the root instance, so this module keeps
  // validating as it does today while other modules move to JSON Schema.
  // Task 5 deletes these two lines. See docs/decisions/0002.
  fastify.setValidatorCompiler(validatorCompiler);
  fastify.setSerializerCompiler(serializerCompiler);

  fastify.addHook('preHandler', authenticate);
  fastify.addHook('preHandler', requireAdmin);

  fastify.get(
    '/',
    {
      schema: {
        querystring: paginationQuerySchemaZod,
        response: {
          200: accountListResponseSchema,
          401: errorResponseSchemaZod,
          403: errorResponseSchemaZod,
        },
      },
    },
    async (request) => {
      const page = await findAllUsers(request.db, request.query);

      return mapPage(page, toAccountResponse);
    },
  );
};
