/* oxlint-disable typescript/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import {
  authenticate,
  MANAGE_ANY_HOTEL,
  requirePermission,
  SESSION_COOKIE,
} from '@api/utils/auth.js';
import { createSession } from '@api/utils/session.js';
import type { AppInstance } from '@api/app.js';
import { users } from '@api/db/schema/index.js';
import { resetState, startTestApp } from '@tests/helpers.js';

describe('authentication preHandlers', () => {
  let app: AppInstance;

  before(async () => {
    app = await startTestApp();

    // Probe routes, so the preHandlers are exercised without a real route's schema.
    app.get('/probe/authenticate', { preHandler: authenticate }, async (request) => request.user);
    app.get(
      '/probe/admin',
      { preHandler: [authenticate, requirePermission(MANAGE_ANY_HOTEL)] },
      async () => ({ ok: true }),
    );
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
      .values({ email: 'a@example.com', name: 'A', passwordHash: 'hash', ...values })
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
      name: 'A',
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

  test('requirePermission refuses a role lacking the permission', async () => {
    const user = await makeUser();

    const response = await app.inject({
      url: '/probe/admin',
      headers: { cookie: await cookieFor(user.id) },
    });

    assert.equal(response.statusCode, 403);
  });

  test('requirePermission passes a role holding the permission', async () => {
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
