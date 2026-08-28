import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { env, logger } from '@api/utils/index.js';
import * as schema from '@api/db/schema/index.js';

// A factory, not a singleton: each Fastify instance MUST own its pool, or
// instances built and closed independently leak across each other.
export const createDbClient = () => {
  const client = postgres(env.DATABASE_URL, {
    // Without a handler postgres.js console.log()s notices outside pino and
    // outside the log level. Debug keeps them reachable without the noise.
    onnotice(notice) {
      logger.debug({ notice }, 'postgres notice');
    },
  });

  const db = drizzle(client, {
    schema,
  });

  return { client, db };
};

// Derived from the factory: drizzle() intersects PostgresJsDatabase with
// `$client`, which the readiness probe needs. A hand-written type dropped it.
export type Database = ReturnType<typeof createDbClient>['db'];
