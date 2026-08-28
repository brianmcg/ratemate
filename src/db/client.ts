import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { env } from '@api/utils/index.js';
import * as schema from '@api/db/schema/index.js';

export type Database = PostgresJsDatabase<typeof schema>;

// A factory rather than a module-level singleton: each Fastify instance owns
// its own connection pool, opened and closed with that instance's lifecycle
// (see dbPlugin). A shared singleton would leak across instances that build
// and close their own app, as an integration test suite would.
export const createDbClient = () => {
  const client = postgres(env.DATABASE_URL, {
    // eslint-disable-next-line @typescript-eslint/no-empty-function -- suppresses postgres.js's default console-logged NOTICE output (e.g. idempotent "already exists" notices on every boot)
    onnotice() {},
  });

  const db = drizzle(client, {
    schema,
  });

  return { client, db };
};
