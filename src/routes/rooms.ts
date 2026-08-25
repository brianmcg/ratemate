import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { rooms } from '@api/db/schemas';

const idParametersSchema = z.object({
  id: z.coerce.number().int(),
});

const roomBodySchema = z
  .object({
    number: z.number().int(),
    beds: z.number().int(),
  })
  .strict();

const roomUpdateBodySchema = roomBodySchema
  .partial()
  .refine((body) => Object.keys(body).length > 0, {
    message: 'At least one field must be provided',
  });

const roomResponseSchema = z.object({
  id: z.number().int(),
  number: z.number().int(),
  beds: z.number().int(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

const notFoundResponseSchema = z.object({
  error: z.string(),
});

export const roomRoutes: FastifyPluginCallbackZod = (fastify, _options, done) => {
  fastify.get(
    '/',
    { schema: { response: { 200: z.array(roomResponseSchema) } } },
    async (request) => request.db.select().from(rooms),
  );

  fastify.get(
    '/:id',
    {
      schema: {
        params: idParametersSchema,
        response: { 200: roomResponseSchema, 404: notFoundResponseSchema },
      },
    },
    async (request, reply) => {
      const [room] = await request.db.select().from(rooms).where(eq(rooms.id, request.params.id));

      if (!room) {
        return reply.code(404).send({ error: 'Room not found' });
      }

      return room;
    },
  );

  fastify.post(
    '/',
    { schema: { body: roomBodySchema, response: { 201: roomResponseSchema } } },
    async (request, reply) => {
      const [room] = await request.db.insert(rooms).values(request.body).returning();

      if (!room) {
        throw new Error('Failed to create room');
      }

      return reply.code(201).send(room);
    },
  );

  fastify.patch(
    '/:id',
    {
      schema: {
        params: idParametersSchema,
        body: roomUpdateBodySchema,
        response: { 200: roomResponseSchema, 404: notFoundResponseSchema },
      },
    },
    async (request, reply) => {
      const [room] = await request.db
        .update(rooms)
        .set(request.body)
        .where(eq(rooms.id, request.params.id))
        .returning();

      if (!room) {
        return reply.code(404).send({ error: 'Room not found' });
      }

      return room;
    },
  );

  fastify.delete(
    '/:id',
    {
      schema: {
        params: idParametersSchema,
        response: { 204: z.void(), 404: notFoundResponseSchema },
      },
    },
    async (request, reply) => {
      const [room] = await request.db
        .delete(rooms)
        .where(eq(rooms.id, request.params.id))
        .returning();

      if (!room) {
        return reply.code(404).send({ error: 'Room not found' });
      }

      return reply.code(204).send();
    },
  );

  done();
};
