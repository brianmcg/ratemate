/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { authenticate, requireAdmin, requireHotel, SESSION_COOKIE } from './auth.js';
import { createSession } from './session.js';
import type { AppInstance } from '@api/app.js';
import { hotels, users } from '@api/db/schema/index.js';
import { resetState, startTestApp } from '@api/test/helpers.js';

describe('authentication preHandlers', () => {
  let app: AppInstance;

  before(async () => {
    app = await startTestApp();

    // Probe routes, so the preHandlers are exercised without any real route
    // being converted yet.
    app.get('/probe/authenticate', { preHandler: authenticate }, async (request) => request.user);
    app.get('/probe/hotel', { preHandler: [authenticate, requireHotel] }, async (request) => ({
      hotelId: request.hotelId,
    }));
    app.get('/probe/admin', { preHandler: [authenticate, requireAdmin] }, async () => ({
      ok: true,
    }));
  });

  beforeEach(async () => {
    await resetState(app);
  });

  after(async () => {
    await app.close();
  });

  const makeUser = async (values: Record<string, unknown> = {}) => {
    const [user] = await app.db
      .insert(users)
      .values({ email: 'a@example.com', passwordHash: 'hash', ...values })
      .returning();
    assert.ok(user);
    return user;
  };

  // The cookie is signed, so a forged id is rejected before redis is touched.
  const cookieFor = async (userId: string) => {
    const { id } = await createSession(app.redis, userId);
    return `${SESSION_COOKIE}=${app.signCookie(id)}`;
  };

  test('no cookie is not authenticated', async () => {
    const response = await app.inject({ url: '/probe/authenticate' });

    assert.equal(response.statusCode, 401);
  });

  test('a cookie for a session that does not exist is not authenticated', async () => {
    const response = await app.inject({
      url: '/probe/authenticate',
      headers: { cookie: `${SESSION_COOKIE}=${app.signCookie('not-a-session')}` },
    });

    assert.equal(response.statusCode, 401);
  });

  // An unsigned or tampered value MUST NOT reach the session store.
  test('an unsigned cookie value is not authenticated', async () => {
    const { id } = await createSession(app.redis, 'user-1');

    const response = await app.inject({
      url: '/probe/authenticate',
      headers: { cookie: `${SESSION_COOKIE}=${id}` },
    });

    assert.equal(response.statusCode, 401);
  });

  test('a valid session identifies the caller', async () => {
    const user = await makeUser({ email: 'owner@example.com' });

    const response = await app.inject({
      url: '/probe/authenticate',
      headers: { cookie: await cookieFor(user.id) },
    });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      id: user.id,
      email: 'owner@example.com',
      role: 'user',
      hotelId: null,
    });
  });

  // A session outliving its account MUST NOT authenticate.
  test('a session whose user is gone is not authenticated', async () => {
    const user = await makeUser();
    const cookie = await cookieFor(user.id);
    await app.db.delete(users);

    const response = await app.inject({ url: '/probe/authenticate', headers: { cookie } });

    assert.equal(response.statusCode, 401);
  });

  test('requireHotel refuses a caller with no hotel', async () => {
    const user = await makeUser();

    const response = await app.inject({
      url: '/probe/hotel',
      headers: { cookie: await cookieFor(user.id) },
    });

    assert.equal(response.statusCode, 403);
  });

  test('requireHotel passes a caller with one, and hotelId comes from identity', async () => {
    const [hotel] = await app.db.insert(hotels).values({ name: 'Seaview' }).returning();
    assert.ok(hotel);
    const user = await makeUser({ hotelId: hotel.id });

    const response = await app.inject({
      url: '/probe/hotel',
      headers: { cookie: await cookieFor(user.id) },
    });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { hotelId: hotel.id });
  });

  test('requireAdmin refuses an ordinary user', async () => {
    const user = await makeUser();

    const response = await app.inject({
      url: '/probe/admin',
      headers: { cookie: await cookieFor(user.id) },
    });

    assert.equal(response.statusCode, 403);
  });

  test('requireAdmin passes the admin', async () => {
    const user = await makeUser({ role: 'admin' });

    const response = await app.inject({
      url: '/probe/admin',
      headers: { cookie: await cookieFor(user.id) },
    });

    assert.equal(response.statusCode, 200);
  });

  test('an anonymous caller is refused before role is considered', async () => {
    const response = await app.inject({ url: '/probe/admin' });

    assert.equal(response.statusCode, 401, 'MUST be 401, not 403');
  });
});
