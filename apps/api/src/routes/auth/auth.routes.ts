import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { type Static, Type } from 'typebox';
import type { Role } from 'schemas';
import { loginBodySchema, sessionResponseSchema, registerBodySchema } from './auth.schema.js';
import { authenticateUser, registerUser } from './auth.service.js';
import { anonymous, sessionAndCsrf } from '@api/openapi.js';
import { findHotelByOwnerId } from '@api/routes/hotels/hotels.service.js';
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
// users later cannot leak by being forgotten. hotelId is resolved by the
// caller, not read off `user`: it is not a column on the users table.
const toSessionResponse = (
  user: { id: string; email: string; name: string; role: string },
  // oxlint-disable-next-line typescript/no-restricted-types -- the wire carries JSON null when the caller owns no hotel
  hotelId: string | null,
  csrfToken: string,
): Static<typeof sessionResponseSchema> => ({
  id: user.id,
  email: user.email,
  name: user.name,
  // AuthenticatedUser.role mirrors Drizzle's plain-string column; users.ts's
  // CHECK constraint is what actually guarantees these two values.
  role: user.role as Role,
  hotelId,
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
        tags: ['Auth'],
        summary: 'Create an account and start a session',
        security: anonymous,
        body: registerBodySchema,
        response: {
          201: sessionResponseSchema,
          400: errorResponse[400],
          409: errorResponse[409],
          429: errorResponse[429],
          500: errorResponse[500],
        },
      },
    },
    async (request, reply) => {
      const user = await registerUser(request.db, request.body);

      // Registering signs the caller in, so the client posts credentials once.
      const { id, session } = await createSession(request.redis, user.id);

      // A brand-new account owns no hotel yet; no query needed to know that.
      return setSessionCookie(reply, id)
        .code(201)
        .send(toSessionResponse(user, null, session.csrfToken));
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
        tags: ['Auth'],
        summary: 'Start a session',
        security: anonymous,
        body: loginBodySchema,
        response: {
          200: sessionResponseSchema,
          400: errorResponse[400],
          401: errorResponse[401],
          429: errorResponse[429],
          500: errorResponse[500],
        },
      },
    },
    async (request, reply) => {
      const user = await authenticateUser(request.db, request.body);
      const hotel = await findHotelByOwnerId(request.db, user.id);

      // A fresh id: reusing one would let a stolen cookie survive a password change.
      const { id, session } = await createSession(request.redis, user.id);

      return setSessionCookie(reply, id)
        .code(200)
        .send(toSessionResponse(user, hotel?.id ?? null, session.csrfToken));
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
          500: errorResponse[500],
        },
      },
    },
    async (request) =>
      toSessionResponse(request.user, request.user.hotelId, request.session.csrfToken),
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
          // Fastify sends no body for a 204 whatever this says. The type provider
          // derives the codes reply.code() accepts here, so omitting it is an error.
          204: Type.Null({ description: 'The session is destroyed and the cookie cleared.' }),
          401: errorResponse[401],
          403: errorResponse[403],
          429: errorResponse[429],
          500: errorResponse[500],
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
