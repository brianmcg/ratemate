import path from 'node:path';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { Logger } from '@api/utils';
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
    Logger.info('MIGRATE', 'Applied pending migrations');
  } finally {
    await client.end();
  }
};

// eslint-disable-next-line unicorn/prefer-top-level-await -- this runs under CommonJS, which has no top-level await
run().catch((error: unknown) => {
  Logger.error('MIGRATE', `Failed to apply migrations: ${String(error)}`);
  // eslint-disable-next-line unicorn/no-process-exit -- a migration runner is a one-shot script; a non-zero exit is how a deploy step reports failure
  process.exit(1);
});
