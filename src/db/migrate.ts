import path from 'node:path';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { logger } from '@api/utils';
import { createDbClient } from '@api/db/client';

// Resolved from this file rather than the working directory, so the compiled
// build finds the migrations copied next to it in dist/db/migrations. A
// cwd-relative './src/db/migrations' only works when the process happens to be
// started from the repo root with the sources present.
// eslint-disable-next-line unicorn/prefer-module -- this compiles to CommonJS, where import.meta.dirname does not exist
const migrationsFolder = path.join(__dirname, 'migrations');

const run = async () => {
  const { client, db } = createDbClient();

  try {
    await migrate(db, { migrationsFolder });
    logger.info('applied pending migrations');
  } finally {
    await client.end();
  }
};

// eslint-disable-next-line unicorn/prefer-top-level-await -- this runs under CommonJS, which has no top-level await
run().catch((error: unknown) => {
  logger.fatal({ err: error }, 'failed to apply migrations');

  // Sets exitCode rather than calling process.exit(): the connection is
  // already closed by run()'s finally, so the process ends on its own once
  // pino's transport has drained. An abrupt exit here would race that worker
  // and lose the reason the deploy step failed.
  process.exitCode = 1;
});
