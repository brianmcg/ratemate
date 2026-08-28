import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import { createDbClient } from '@api/db/client.js';

export type { Database } from '@api/db/client.js';

// This plugin MUST NOT run migrations: every replica would migrate as it
// boots. `yarn db:migrate` owns that as a one-shot step.
export const dbPlugin = fp(async (fastify: FastifyInstance) => {
  const { client, db } = createDbClient();

  // Thrown, not logged: the caller reports it.
  try {
    await client`select 1`;
  } catch (error: unknown) {
    throw new Error(`Failed to connect to database: ${String(error)}`, { cause: error });
  }

  fastify.log.info('connected to database');

  fastify.decorate('db', db);

  fastify.decorateRequest('db', {
    getter() {
      return this.server.db;
    },
  });

  fastify.addHook('onClose', async () => {
    await client.end();
    fastify.log.info('closed database connection');
  });
});
