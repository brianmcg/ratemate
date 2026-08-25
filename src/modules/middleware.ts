import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import { Redis } from '../utils';
import { db } from '../db';

const middleware = fp(async (fastify: FastifyInstance) => {
  fastify.decorate('db', db);
  fastify.decorate('redis', Redis);

  fastify.decorateRequest('db', {
    getter() {
      return this.server.db;
    },
  });
  fastify.decorateRequest('redis', {
    getter() {
      return this.server.redis;
    },
  });
});

export { middleware };
