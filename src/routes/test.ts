import type { FastifyPluginAsync } from 'fastify';

export const testRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/', async (request, response) => {
    const visits = Number((await request.redis.get('visits')) ?? 0);

    await request.redis.incr('visits');

    response.send({
      hello: 'world',
      visits,
    });
  });
};
