import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { env, logger } from '@api/utils/index.js';
import * as schema from '@api/db/schema/index.js';

// A factory rather than a module-level singleton: each Fastify instance owns
// its own connection pool, opened and closed with that instance's lifecycle
// (see dbPlugin). A shared singleton would leak across instances that build
// and close their own app, as an integration test suite would.
export const createDbClient = () => {
  const client = postgres(env.DATABASE_URL, {
    // Postgres sends NOTICE for things that are not errors -- most often the
    // idempotent "relation already exists, skipping" a migration emits on
    // every boot. Without a handler postgres.js console.log()s each one as a
    // raw object, outside pino and outside the log level, which is why this
    // was previously an empty function that dropped them.
    //
    // Routed to debug instead: silent at the default level, but visible with
    // the rest of the structured output at LOG_LEVEL=debug. Not all notices
    // are noise -- deprecated syntax, truncated identifiers and transaction
    // anomalies arrive this way too, and discarding them meant they could not
    // be seen even when deliberately debugging.
    onnotice(notice) {
      logger.debug({ notice }, 'postgres notice');
    },
  });

  const db = drizzle(client, {
    schema,
  });

  return { client, db };
};

// Derived from the factory rather than written out as PostgresJsDatabase<...>:
// drizzle() returns that intersected with `$client`, the underlying postgres.js
// client, which the readiness probe uses to get a cancellable query. Spelling
// the type by hand dropped `$client` and would drift again.
export type Database = ReturnType<typeof createDbClient>['db'];
