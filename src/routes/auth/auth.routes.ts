import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { type Static, Type } from 'typebox';
import { loginBodySchema, sessionResponseSchema, registerBodySchema } from './auth.schema.js';
import { authenticateUser, registerUser } from './auth.service.js';
import type { User } from '@api/db/schema/index.js';
import {
  authenticate,
  clearSessionCookie,
  createSession,
  destroySession,
  env,
  errorResponseSchema,
  requireCsrf,
  setSessionCookie,
} from '@api/utils/index.js';

// Built field by field rather than by deleting the hash, so a column added to
// users later cannot leak by being forgotten.
const toSessionResponse = (
  user: User,
  csrfToken: string,
): Static<typeof sessionResponseSchema> => ({
  id: user.id,
  email: user.email,
  role: user.role,
  hotelId: user.hotelId,
  csrfToken,
});

export const authRoutes: FastifyPluginAsyncTypebox = async (fastify) => {
  fastify.post(
    '/register',
    {
      // A 409 necessarily discloses that an address is taken, so the rate of that
      // disclosure is what is bounded rather than the disclosure itself.
      config: {
        rateLimit: {
          max: env.AUTH_RATE_LIMIT_MAX,
          timeWindow: env.AUTH_RATE_LIMIT_WINDOW,
        },
      },
      schema: {
        body: registerBodySchema,
        response: {
          201: sessionResponseSchema,
          400: errorResponseSchema,
          409: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const user = await registerUser(request.db, request.body);

      // Registering signs the caller in, so the client posts credentials once.
      const { id, session } = await createSession(request.redis, user.id);

      return setSessionCookie(reply, id).code(201).send(toSessionResponse(user, session.csrfToken));
    },
  );

  fastify.post(
    '/login',
    {
      // Its own allowance, so credential stuffing cannot hide in the global budget.
      config: {
        rateLimit: {
          max: env.AUTH_RATE_LIMIT_MAX,
          timeWindow: env.AUTH_RATE_LIMIT_WINDOW,
        },
      },
      schema: {
        body: loginBodySchema,
        response: {
          200: sessionResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const user = await authenticateUser(request.db, request.body);

      // A fresh id: reusing one would let a stolen cookie survive a password change.
      const { id, session } = await createSession(request.redis, user.id);

      return setSessionCookie(reply, id).code(200).send(toSessionResponse(user, session.csrfToken));
    },
  );

  fastify.get(
    '/me',
    {
      preHandler: authenticate,
      schema: {
        response: {
          200: sessionResponseSchema,
          401: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request) => ({
      ...request.user,
      csrfToken: request.session.csrfToken,
    }),
  );

  fastify.post(
    '/logout',
    {
      preHandler: [authenticate, requireCsrf],
      schema: {
        response: {
          // Fastify sends no body for a 204 whatever this says. The type provider
          // derives the codes reply.code() accepts here, so omitting it is an error.
          204: Type.Null(),
          401: errorResponseSchema,
          403: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      // Removed server side, so a copy of the cookie stops working too.
      await destroySession(request.redis, request.session.id);

      return clearSessionCookie(reply).code(204).send();
    },
  );
};
