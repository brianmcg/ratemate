import path from 'node:path';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { createClient } from 'redis';
import { buildApp, type AppInstance } from '@api/app.js';
import { createDbClient } from '@api/db/client.js';
import { rooms, users } from '@api/db/schema/index.js';
import { env, logger } from '@api/utils/index.js';

// Resolved from this file so it works whether the suite runs from source or a
// build, the same reasoning as src/db/migrate.ts.
const migrationsFolder = path.join(import.meta.dirname, '..', 'db', 'migrations');

// CREATE DATABASE has no IF NOT EXISTS, so this checks first. Connects to the
// maintenance database, since a database cannot be created from inside itself.
const ensureDatabase = async () => {
  const url = new URL(env.DATABASE_URL);
  const name = url.pathname.slice(1);

  const adminUrl = new URL(url.href);
  adminUrl.pathname = '/postgres';

  const admin = postgres(adminUrl.href, {
    onnotice(notice) {
      logger.debug({ notice }, 'postgres notice');
    },
  });

  try {
    const [existing] = await admin`select 1 from pg_database where datname = ${name}`;

    if (!existing) {
      // An identifier cannot be a bind parameter. The name comes from
      // DATABASE_URL, which the operator sets, not from a request.
      await admin.unsafe(`create database "${name}"`);
    }
  } finally {
    await admin.end();
  }
};

// Idempotent, and called by each suite's before() hook rather than a global
// setup step, so a single test file can be run on its own. Tests run with
// --test-concurrency=1 so two files cannot migrate at once.
export const setupDatabase = async () => {
  await ensureDatabase();

  const { client, db } = createDbClient();

  try {
    await migrate(db, { migrationsFolder });
  } finally {
    await client.end();
  }
};

// A fresh instance per suite: buildApp opens its own pool and the caller closes
// it, which is the property the db/redis factories exist to provide.
export const startTestApp = async (): Promise<AppInstance> => {
  await setupDatabase();
  return buildApp();
};

// The limiter counts in redis, keyed by client address, so its state outlives
// an app instance and is shared by every suite -- one file's requests would
// otherwise spend another file's allowance, making failures depend on the
// order files happen to run in. Cleared with a raw client rather than through
// RedisClient, which deliberately exposes only what the app itself calls.
const resetRateLimits = async () => {
  const client = createClient({ url: env.REDIS_URL, disableOfflineQueue: true });
  await client.connect();

  try {
    const keys = await client.keys('ratelimit:*');

    if (keys.length > 0) {
      await client.del(keys);
    }
  } finally {
    await client.close();
  }
};

// Between tests rather than after, so a failing test leaves its rows for
// inspection but cannot leak them into the next one.
export const resetState = async (app: AppInstance) => {
  await app.db.delete(rooms);
  await app.db.delete(users);
  await resetRateLimits();
};
