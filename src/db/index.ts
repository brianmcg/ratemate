import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { Logger } from '@api/utils';
import { createDbClient } from '@api/db/client';

export type { Database } from '@api/db/client';

export const dbPlugin = fp(async (fastify: FastifyInstance) => {
  const { client, db } = createDbClient();

  await client`select 1`
    .then(() => {
      Logger.info('INIT', 'Connected to database');
    })
    .catch((error: unknown) => {
      Logger.error('INIT', `Failed to connect to database ${String(error)}}`);
      throw new Error(`Failed to connect to database ${String(error)}`);
    });

  await migrate(db, {
    migrationsFolder: './src/db/migrations',
  })
    .then(() => {
      Logger.info('INIT', 'Migrated database');
    })
    .catch((error: unknown) => {
      Logger.error('INIT', `Failed to migrate database ${String(error)}`);
      throw new Error(`Failed to migrate database ${String(error)}`);
    });

  fastify.decorate('db', db);

  fastify.decorateRequest('db', {
    getter() {
      return this.server.db;
    },
  });

  fastify.addHook('onClose', async () => {
    await client.end();
    Logger.info('INIT', 'Closed database connection');
  });
});
