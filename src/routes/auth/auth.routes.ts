import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { registerBodySchema, userResponseSchema } from './auth.schema.js';
import { registerUser } from './auth.service.js';
import type { User } from '@api/db/schema/index.js';
import { createSession, errorResponseSchema, setSessionCookie } from '@api/utils/index.js';

// Drizzle returns Date; the wire carries ISO strings. The hash is dropped here
// rather than in the query, so a new column cannot leak by being forgotten.
const toUserResponse = (user: User) => ({
  id: user.id,
  email: user.email,
  role: user.role,
  hotelId: user.hotelId,
  createdAt: user.createdAt.toISOString(),
  updatedAt: user.updatedAt.toISOString(),
});

export const authRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.post(
    '/register',
    {
      schema: {
        body: registerBodySchema,
        response: { 201: userResponseSchema, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const user = await registerUser(request.db, request.body);

      // Registering signs the caller in, so the client does not have to post
      // the same credentials twice.
      const { id } = await createSession(request.redis, user.id);

      return setSessionCookie(reply, id).code(201).send(toUserResponse(user));
    },
  );
};
