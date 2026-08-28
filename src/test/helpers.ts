import path from 'node:path';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { createClient } from 'redis';
import { buildApp, type AppInstance } from '@api/app.js';
import { createDbClient } from '@api/db/client.js';
import { hotels, rooms, users } from '@api/db/schema/index.js';
import { env, logger } from '@api/utils/index.js';

// Resolved from this file, so source and build both work.
const migrationsFolder = path.join(import.meta.dirname, '..', 'db', 'migrations');

// CREATE DATABASE has no IF NOT EXISTS, and cannot run from inside the
// database it creates.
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
      // An identifier cannot be a bind parameter. The name is operator-set.
      await admin.unsafe(`create database "${name}"`);
    }
  } finally {
    await admin.end();
  }
};

// Called per suite so a single file can run alone. --test-concurrency=1 keeps
// two files from migrating at once.
export const setupDatabase = async () => {
  await ensureDatabase();

  const { client, db } = createDbClient();

  try {
    await migrate(db, { migrationsFolder });
  } finally {
    await client.end();
  }
};

// A fresh instance per suite, which is what the db/redis factories provide.
export const startTestApp = async (): Promise<AppInstance> => {
  await setupDatabase();
  return buildApp();
};

// Limiter state outlives an app instance and is shared by every suite, so one
// file would spend another's allowance. Uses a raw client because RedisClient
// exposes only what the app calls.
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

// Between tests, so a failing test leaves its rows but cannot leak them.
export const resetState = async (app: AppInstance) => {
  // Rooms first: their foreign key onto hotels is ON DELETE RESTRICT.
  await app.db.delete(rooms);
  await app.db.delete(hotels);
  await app.db.delete(users);
  await resetRateLimits();
};
