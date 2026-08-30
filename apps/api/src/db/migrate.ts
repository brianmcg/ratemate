import path from 'node:path';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { logger } from '@api/utils/index.js';
import { createDbClient } from '@api/db/client.js';

// Resolved from this file, not the cwd, so the compiled build finds
// dist/db/migrations.
const migrationsFolder = path.join(import.meta.dirname, 'migrations');

const run = async () => {
  const { client, db } = createDbClient();

  try {
    await migrate(db, { migrationsFolder });
    logger.info('applied pending migrations');
  } finally {
    await client.end();
  }
};

try {
  await run();
} catch (error: unknown) {
  logger.fatal({ err: error }, 'failed to apply migrations');

  // Sets exitCode rather than exiting: an abrupt exit races pino's transport
  // and loses the reason the step failed.
  process.exitCode = 1;
}
