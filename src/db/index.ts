import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import { logger } from '@api/utils';
import { createDbClient } from '@api/db/client';

export type { Database } from '@api/db/client';

// Deliberately does not run migrations. Applying them here means every replica
// migrates as it boots -- a race when several start together -- and every app
// instance an integration suite builds re-runs the migrator. `yarn db:migrate`
// (src/db/migrate.ts) owns that instead, as a step that runs once before the
// app starts.
export const dbPlugin = fp(async (fastify: FastifyInstance) => {
  const { client, db } = createDbClient();

  // Thrown, not logged: the caller reports the failure, so logging it here too
  // would print the same problem twice.
  try {
    await client`select 1`;
  } catch (error: unknown) {
    throw new Error(`Failed to connect to database: ${String(error)}`, { cause: error });
  }

  logger.info('INIT', 'Connected to database');

  fastify.decorate('db', db);

  fastify.decorateRequest('db', {
    getter() {
      return this.server.db;
    },
  });

  fastify.addHook('onClose', async () => {
    await client.end();
    logger.info('SHUTDOWN', 'Closed database connection');
  });
});
