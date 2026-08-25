import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { env, Logger } from '@api/utils';
import * as schema from '@api/db/schemas';

export type Database = PostgresJsDatabase<typeof schema>;

// eslint-disable-next-line import-x/no-mutable-exports -- reassigned once `initDb` connects
export let db: Database;

export const initDb = async () => {
  const client = postgres(env.DATABASE_URL, {
    // eslint-disable-next-line @typescript-eslint/no-empty-function -- suppresses postgres.js's default console-logged NOTICE output (e.g. idempotent "already exists" notices on every boot)
    onnotice() {},
  });

  await client`select 1`
    .then(() => {
      Logger.info('INIT', 'Connected to database');
    })
    .catch((error: unknown) => {
      Logger.error('INIT', `Failed to connect to database ${String(error)}}`);
      throw new Error(`Failed to connect to database ${String(error)}`);
    });

  db = drizzle(client, {
    schema,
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
};
