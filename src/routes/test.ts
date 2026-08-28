import type { FastifyPluginAsync } from 'fastify';

export const testRoutes: FastifyPluginAsync = async (fastify) => {
  // Returned rather than sent through the reply: in an async handler the two
  // styles do not mix, and every other route here returns its payload.
  fastify.get('/', async (request) => {
    // One INCR, not a get followed by an incr -- reading and incrementing
    // separately lets two concurrent requests both read the same count and
    // report it twice. The reply therefore counts this visit.
    const visits = await request.redis.incr('visits');

    return {
      hello: 'world',
      visits,
    };
  });
};
