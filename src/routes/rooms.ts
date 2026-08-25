import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { rooms } from '@api/db/schemas';

type IdParameters = {
  id: number;
};

type RoomBody = {
  number: number;
  beds: number;
};

type RoomUpdateBody = {
  number?: number;
  beds?: number;
};

const idParametersSchema = {
  type: 'object',
  properties: {
    id: { type: 'integer' },
  },
  required: ['id'],
} as const;

const roomBodySchema = {
  type: 'object',
  properties: {
    number: { type: 'integer' },
    beds: { type: 'integer' },
  },
  required: ['number', 'beds'],
  additionalProperties: false,
} as const;

const roomUpdateBodySchema = {
  type: 'object',
  properties: {
    number: { type: 'integer' },
    beds: { type: 'integer' },
  },
  additionalProperties: false,
  minProperties: 1,
} as const;

const roomResponseSchema = {
  type: 'object',
  properties: {
    id: { type: 'integer' },
    number: { type: 'integer' },
    beds: { type: 'integer' },
    createdAt: { type: 'string' },
    updatedAt: { type: 'string' },
  },
} as const;

const notFoundResponseSchema = {
  type: 'object',
  properties: {
    error: { type: 'string' },
  },
} as const;

export const roomRoutes = (fastify: FastifyInstance, _: unknown, done: () => void) => {
  fastify.get(
    '/',
    { schema: { response: { 200: { type: 'array', items: roomResponseSchema } } } },
    async (request) => request.db.select().from(rooms),
  );

  fastify.get<{ Params: IdParameters }>(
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

  fastify.post<{ Body: RoomBody }>(
    '/',
    { schema: { body: roomBodySchema, response: { 201: roomResponseSchema } } },
    async (request, reply) => {
      const [room] = await request.db.insert(rooms).values(request.body).returning();

      return reply.code(201).send(room);
    },
  );

  fastify.patch<{ Params: IdParameters; Body: RoomUpdateBody }>(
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

  fastify.delete<{ Params: IdParameters }>(
    '/:id',
    {
      schema: {
        params: idParametersSchema,
        response: { 404: notFoundResponseSchema },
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
