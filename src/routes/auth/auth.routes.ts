import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { type Static, Type } from 'typebox';
import { loginBodySchema, sessionResponseSchema, registerBodySchema } from './auth.schema.js';
import { authenticateUser, registerUser } from './auth.service.js';
import { anonymous, sessionAndCsrf } from '@api/openapi.js';
import type { User } from '@api/db/schema/index.js';
import {
  authenticate,
  clearSessionCookie,
  createSession,
  destroySession,
  env,
  errorResponse,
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
      // A 409 necessarily tells a caller the address is taken, so this endpoint
      // is an enumeration oracle. The rate of that disclosure is what is
      // bounded, since the disclosure itself cannot be avoided.
      config: {
        rateLimit: {
          max: env.AUTH_RATE_LIMIT_MAX,
          timeWindow: env.AUTH_RATE_LIMIT_WINDOW,
        },
      },
      schema: {
        tags: ['Auth'],
        summary: 'Create an account and start a session',
        security: anonymous,
        body: registerBodySchema,
        response: {
          201: sessionResponseSchema,
          400: errorResponse[400],
          409: errorResponse[409],
          429: errorResponse[429],
        },
      },
    },
    async (request, reply) => {
      const user = await registerUser(request.db, request.body);

      // Registering signs the caller in, so the client does not have to post
      // the same credentials twice.
      const { id, session } = await createSession(request.redis, user.id);

      return setSessionCookie(reply, id).code(201).send(toSessionResponse(user, session.csrfToken));
    },
  );

  fastify.post(
    '/login',
    {
      // Its own allowance, keyed by method and url, so credential stuffing
      // cannot hide inside the global per-minute budget.
      config: {
        rateLimit: {
          max: env.AUTH_RATE_LIMIT_MAX,
          timeWindow: env.AUTH_RATE_LIMIT_WINDOW,
        },
      },
      schema: {
        tags: ['Auth'],
        summary: 'Start a session',
        security: anonymous,
        body: loginBodySchema,
        response: {
          200: sessionResponseSchema,
          400: errorResponse[400],
          401: errorResponse[401],
          429: errorResponse[429],
        },
      },
    },
    async (request, reply) => {
      const user = await authenticateUser(request.db, request.body);

      // A fresh id on every login: reusing one would let a stolen cookie
      // survive a password change.
      const { id, session } = await createSession(request.redis, user.id);

      return setSessionCookie(reply, id).code(200).send(toSessionResponse(user, session.csrfToken));
    },
  );

  fastify.get(
    '/me',
    {
      preHandler: authenticate,
      schema: {
        tags: ['Auth'],
        summary: 'Read the current session',
        response: {
          200: sessionResponseSchema,
          401: errorResponse[401],
          429: errorResponse[429],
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
        tags: ['Auth'],
        summary: 'End the session',
        security: sessionAndCsrf,
        response: {
          // Type.Null() rather than omitted: the type provider derives the
          // codes reply.code() accepts from this map. No body is sent either
          // way. The strip is upstream behaviour, not this code's, so
          // tests/routes/auth/auth.test.ts guards it. See docs/decisions/0002.
          204: Type.Null({ description: 'The session is destroyed and the cookie cleared.' }),
          401: errorResponse[401],
          403: errorResponse[403],
          429: errorResponse[429],
        },
      },
    },
    async (request, reply) => {
      // Removed server side, not merely cleared in the browser: a copy of the
      // cookie MUST stop working too.
      await destroySession(request.redis, request.session.id);

      return clearSessionCookie(reply).code(204).send();
    },
  );
};
