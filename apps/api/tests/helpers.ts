import path from 'node:path';
import type { LightMyRequestResponse } from 'fastify';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { createClient } from 'redis';
import { buildApp, type AppInstance } from '@api/app.js';
import { createDbClient } from '@api/db/client.js';
import { seedUser } from '@api/db/seed.js';
import { hotels, users } from '@api/db/schema/index.js';
import { env, logger } from '@api/utils/index.js';
import type { HotelResource, HotelResponse } from '@tests/types.js';

// Resolved from this file. Tests never reach dist, so no build-relative form.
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

// Called per suite so a file can run alone. --test-concurrency=1 keeps two
// files from migrating at once.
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

// Redis state outlives an app instance: a surviving session would let one file
// authenticate as another file's user, and limiter keys spend its allowance.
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

// Only the name=value pair; the attributes are for the browser. Ready to pass
// straight back to inject() as a Cookie header.
export const sessionCookie = (response: LightMyRequestResponse): string => {
  const raw = response.headers['set-cookie'];
  const header = Array.isArray(raw) ? raw[0] : raw;

  return String(header).split(';', 1)[0] ?? '';
};

export const registerUser = async (
  app: AppInstance,
  email = 'owner@example.com',
  password = 'a good password',
  name = 'Owner',
): Promise<{ user: { id: string; email: string }; cookie: string }> => {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/auth/register',
    headers: { 'content-type': 'application/json' },
    payload: { email, name, password },
  });

  if (response.statusCode !== 201) {
    throw new Error(`registerUser failed: ${response.statusCode} ${response.payload}`);
  }

  return {
    user: response.json<{ id: string; email: string }>(),
    cookie: sessionCookie(response),
  };
};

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

// Seeded through the real script path: no HTTP route grants the role, so a test
// cannot take a shortcut a caller could not.
export const loginAsAdmin = async (
  app: AppInstance,
  email = 'admin@example.com',
  password = 'a good password',
): Promise<{ cookie: string; csrfToken: string }> => {
  await seedUser(app.db, email, password, 'admin');

  const response = await app.inject({
    method: 'POST',
    url: '/v1/auth/login',
    headers: { 'content-type': 'application/json' },
    payload: { email, password },
  });

  if (response.statusCode !== 200) {
    throw new Error(`loginAsAdmin failed: ${response.statusCode} ${response.payload}`);
  }

  return {
    cookie: sessionCookie(response),
    csrfToken: response.json<{ csrfToken: string }>().csrfToken,
  };
};

export type TestAuth = { cookie: string; csrfToken: string };

// The session and the token that session issued. Every mutating request carries
// both; a safe one needs neither.
export const authHeaders = ({ cookie, csrfToken }: TestAuth) => ({
  cookie,
  'x-csrf-token': csrfToken,
});

// The same, for a request that carries a body. A bodyless request MUST NOT set
// this: Fastify refuses an empty body declared as JSON.
export const jsonHeaders = (auth: TestAuth) => ({
  ...authHeaders(auth),
  'content-type': 'application/json',
});

// A write sends a document. Suites keep naming the flat body they mean, and
// this is where it becomes one — so a test about behaviour does not spell the
// envelope, and one about the envelope builds it itself.
// A PATCH may carry a relationship and no attributes at all, so an empty set
// is omitted rather than sent as `{}` — which the schema refuses, since a
// present `attributes` MUST carry the name.
export const hotelDocument = (
  { ownerId, ...attributes }: Record<string, unknown>,
  id?: string,
) => ({
  data: {
    type: 'hotels',
    ...(id !== undefined && { id }),
    ...(Object.keys(attributes).length > 0 && { attributes }),
    ...(ownerId !== undefined && {
      relationships: { owner: { data: { type: 'users', id: ownerId } } },
    }),
  },
});

export const accountDocument = (attributes: Record<string, unknown>, id?: string) => ({
  data: { type: 'users', ...(id !== undefined && { id }), attributes },
});

// The only place the hotel-creation URL appears, so a change to it is one edit.
export const postHotel = async (
  app: AppInstance,
  auth: TestAuth,
  payload?: Record<string, unknown>,
) =>
  app.inject({
    method: 'POST',
    url: '/v1/hotels',
    headers: jsonHeaders(auth),
    payload: hotelDocument(payload ?? { name: 'Seaview' }),
  });

export const createHotel = async (
  app: AppInstance,
  auth: TestAuth,
  name = 'Seaview',
): Promise<HotelResource> => {
  const response = await postHotel(app, auth, { name });

  if (response.statusCode !== 201) {
    throw new Error(`createHotel failed: ${response.statusCode} ${response.payload}`);
  }

  return response.json<HotelResponse>().data;
};

export const readOwnHotel = async (app: AppInstance, auth: TestAuth) =>
  app.inject({ url: '/v1/hotels/me', headers: { cookie: auth.cookie } });

// Between tests, so a failing test leaves its rows but cannot leak them.
export const resetState = async (app: AppInstance) => {
  await app.db.delete(hotels);
  await app.db.delete(users);
  await resetRedis();
};
