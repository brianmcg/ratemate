import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { env, logger } from '@api/utils/index.js';
import * as schema from '@api/db/schema/index.js';

// A factory, not a singleton: instances built and closed independently would
// otherwise leak pools across each other.
export const createDbClient = () => {
  const client = postgres(env.DATABASE_URL, {
    // Without a handler, notices are console.log()ed outside pino and its level.
    onnotice(notice) {
      logger.debug({ notice }, 'postgres notice');
    },
  });

  const db = drizzle(client, {
    schema,
  });

  return { client, db };
};

// Derived, not hand-written: drizzle() intersects PostgresJsDatabase with
// `$client`, which the readiness probe reads.
export type Database = ReturnType<typeof createDbClient>['db'];
