import path from 'node:path';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { createClient } from 'redis';
import { buildApp, type AppInstance } from '@api/app.js';
import { createDbClient } from '@api/db/client.js';
import { seedAdmin } from '@api/db/seed.js';
import { hotels, rooms, users } from '@api/db/schema/index.js';
import { env, logger } from '@api/utils/index.js';
import type { HotelResponse } from '@tests/types.js';

// Resolved from this file to the generated SQL in src. The tests are never
// compiled into dist, so unlike src/db/migrate.ts this only ever runs from
// source and needs no build-relative form.
const migrationsFolder = path.join(import.meta.dirname, '..', 'src', 'db', 'migrations');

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

// Redis state outlives an app instance and is shared by every suite. Limiter
// keys let one file spend another's allowance; a surviving session would let
// one file authenticate as another file's user. Uses a raw client because
// RedisClient exposes only what the app calls.
const resetRedis = async () => {
  const client = createClient({ url: env.REDIS_URL, disableOfflineQueue: true });
  await client.connect();

  try {
    const keys = [...(await client.keys('ratelimit:*')), ...(await client.keys('session:*'))];

    if (keys.length > 0) {
      await client.del(keys);
    }
  } finally {
    await client.close();
  }
};

// Registers an account and hands back the session cookie, so a suite testing
// something else does not repeat the same eight lines. Returns the raw Cookie
// header value, ready to pass straight to inject().
export const registerUser = async (
  app: AppInstance,
  email = 'owner@example.com',
  password = 'a good password',
): Promise<{ user: { id: string; email: string }; cookie: string }> => {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/auth/register',
    headers: { 'content-type': 'application/json' },
    payload: { email, password },
  });

  if (response.statusCode !== 201) {
    throw new Error(`registerUser failed: ${response.statusCode} ${response.payload}`);
  }

  const raw = response.headers['set-cookie'];
  const header = Array.isArray(raw) ? raw[0] : raw;

  return {
    user: response.json<{ id: string; email: string }>(),
    // Only the name=value pair; the attributes are for the browser.
    cookie: String(header).split(';', 1)[0] ?? '',
  };
};

// Registers, then hands back everything a mutating request needs: the cookie
// and the csrf token that is bound to it.
export const loginAs = async (
  app: AppInstance,
  email = 'owner@example.com',
  password = 'a good password',
): Promise<{ cookie: string; csrfToken: string; userId: string }> => {
  const { cookie, user } = await registerUser(app, email, password);

  const me = await app.inject({ url: '/v1/auth/me', headers: { cookie } });

  if (me.statusCode !== 200) {
    throw new Error(`loginAs failed: ${me.statusCode} ${me.payload}`);
  }

  return { cookie, csrfToken: me.json<{ csrfToken: string }>().csrfToken, userId: user.id };
};

// Seeds the admin through the real script path, then signs in. There is no
// HTTP route that grants the role, so a test cannot take a shortcut a caller
// could not.
export const loginAsAdmin = async (
  app: AppInstance,
  email = 'admin@example.com',
  password = 'a good password',
): Promise<{ cookie: string; csrfToken: string }> => {
  await seedAdmin(app.db, email, password);

  const response = await app.inject({
    method: 'POST',
    url: '/v1/auth/login',
    headers: { 'content-type': 'application/json' },
    payload: { email, password },
  });

  if (response.statusCode !== 200) {
    throw new Error(`loginAsAdmin failed: ${response.statusCode} ${response.payload}`);
  }

  const raw = response.headers['set-cookie'];
  const header = Array.isArray(raw) ? raw[0] : raw;

  return {
    cookie: String(header).split(';', 1)[0] ?? '',
    csrfToken: response.json<{ csrfToken: string }>().csrfToken,
  };
};

// What a mutating request needs. Named so suites stop restating it inline.
export type TestAuth = { cookie: string; csrfToken: string };

// The raw response, for the suites that assert a rejection. This is the ONLY
// place the hotel-creation URL appears, so a change to it is one edit.
export const postHotel = async (
  app: AppInstance,
  auth: TestAuth,
  payload?: Record<string, unknown>,
) =>
  app.inject({
    method: 'POST',
    url: '/v1/hotels',
    headers: {
      cookie: auth.cookie,
      'x-csrf-token': auth.csrfToken,
      'content-type': 'application/json',
    },
    payload: payload ?? { name: 'Seaview' },
  });

// The happy path, for suites that need a hotel rather than a response.
export const createHotel = async (
  app: AppInstance,
  auth: TestAuth,
  name = 'Seaview',
): Promise<HotelResponse> => {
  const response = await postHotel(app, auth, { name });

  if (response.statusCode !== 201) {
    throw new Error(`createHotel failed: ${response.statusCode} ${response.payload}`);
  }

  return response.json<HotelResponse>();
};

// Reads the caller's own hotel. For suites that need to verify a hotel from the
// owner's side without restating the URL of a route they are not testing.
export const readOwnHotel = async (app: AppInstance, auth: TestAuth) =>
  app.inject({ url: '/v1/hotels/me', headers: { cookie: auth.cookie } });

// Between tests, so a failing test leaves its rows but cannot leak them.
export const resetState = async (app: AppInstance) => {
  await app.db.delete(rooms);
  await app.db.delete(hotels);
  await app.db.delete(users);
  await resetRedis();
};
