/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { after, before, beforeEach, describe, test } from 'node:test';
import * as redis from 'redis';
import type { RedisClientType } from 'redis';
import { RedisClient } from '@api/utils/redis.js';
import { createSession, destroySession, readSession } from '@api/utils/session.js';
import type { AppInstance } from '@api/app.js';
import { resetState, startTestApp } from '@tests/helpers.js';

describe('sessions', () => {
  let app: AppInstance;

  before(async () => {
    app = await startTestApp();
  });

  beforeEach(async () => {
    await resetState(app);
  });

  after(async () => {
    await app.close();
  });

  test('a created session reads back with its user', async () => {
    const { id } = await createSession(app.redis, 'user-1');

    const session = await readSession(app.redis, id);

    assert.equal(session?.userId, 'user-1');
  });

  test('an unknown id reads as nothing', async () => {
    assert.equal(await readSession(app.redis, 'no-such-session'), undefined);
  });

  // Guessing a session id must be infeasible, so ids MUST NOT collide or follow
  // a sequence.
  test('two sessions get different ids and different csrf tokens', async () => {
    const first = await createSession(app.redis, 'user-1');
    const second = await createSession(app.redis, 'user-1');

    assert.notEqual(first.id, second.id);
    assert.notEqual(first.session.csrfToken, second.session.csrfToken);
  });

  test('a session id is long enough to be unguessable', async () => {
    const { id } = await createSession(app.redis, 'user-1');

    // 32 random bytes, base64url encoded.
    assert.ok(id.length >= 43, `id was ${id.length} characters`);
  });

  // Logout MUST end access immediately. This is the property a signed token
  // cannot offer, and the reason sessions were chosen over JWT.
  test('a destroyed session stops authenticating at once', async () => {
    const { id } = await createSession(app.redis, 'user-1');

    await destroySession(app.redis, id);

    assert.equal(await readSession(app.redis, id), undefined);
  });

  test('destroying an unknown session is not an error', async () => {
    await destroySession(app.redis, 'no-such-session');

    assert.equal(await readSession(app.redis, 'no-such-session'), undefined);
  });

  // A session in active use MUST NOT expire underneath its owner.
  test('reading a session pushes its expiry out', async () => {
    const { id } = await createSession(app.redis, 'user-1', 1);

    // Refreshes the one-second ttl to sixty.
    await readSession(app.redis, id, 60);
    await sleep(1200);

    assert.ok(await readSession(app.redis, id), 'the session MUST have been refreshed');
  });

  // The rate limiter runs skipOnError and serves traffic during a Redis outage.
  // Authentication MUST NOT: an unreachable store fails the request closed.
  test('a redis failure rejects rather than reading as no session', async () => {
    const client: RedisClientType = redis.createClient({
      url: 'redis://127.0.0.1:6390',
      disableOfflineQueue: true,
    });

    await assert.rejects(
      async () => readSession(new RedisClient(client), 'any-id'),
      /client is closed/iv,
    );
  });
});
