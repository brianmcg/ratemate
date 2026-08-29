import {
  type FastifyPluginAsyncZod,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import { z } from 'zod';
import { loginBodySchema, sessionResponseSchema, registerBodySchema } from './auth.schema.js';
import { authenticateUser, registerUser } from './auth.service.js';
import type { User } from '@api/db/schema/index.js';
import {
  authenticate,
  clearSessionCookie,
  createSession,
  destroySession,
  env,
  errorResponseSchemaZod,
  requireCsrf,
  setSessionCookie,
} from '@api/utils/index.js';

// Built field by field rather than by deleting the hash, so a column added to
// users later cannot leak by being forgotten.
const toSessionResponse = (user: User, csrfToken: string) => ({
  id: user.id,
  email: user.email,
  role: user.role,
  hotelId: user.hotelId,
  csrfToken,
});

export const authRoutes: FastifyPluginAsyncZod = async (fastify) => {
  // Zod, set here rather than on the root instance, so this module keeps
  // validating as it does today while other modules move to JSON Schema.
  // Task 6 deletes these two lines. See docs/decisions/0002.
  fastify.setValidatorCompiler(validatorCompiler);
  fastify.setSerializerCompiler(serializerCompiler);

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
        body: registerBodySchema,
        response: { 201: sessionResponseSchema, 409: errorResponseSchemaZod },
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
        body: loginBodySchema,
        response: { 200: sessionResponseSchema, 401: errorResponseSchemaZod },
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
        response: { 200: sessionResponseSchema, 401: errorResponseSchemaZod },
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
          204: z.void(),
          401: errorResponseSchemaZod,
          403: errorResponseSchemaZod,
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
