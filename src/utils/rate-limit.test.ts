// The describe() and test() functions from node:test both return promises the
// runner owns; awaiting them is not how the API is used, so the rule is off for
// this file rather than every call being prefixed with void.
/* eslint-disable @typescript-eslint/no-floating-promises -- see above */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { AppInstance } from '@api/app.js';
import { resetState, startTestApp } from '@api/test/helpers.js';
import { env } from '@api/utils/index.js';

// Deliberately far below RATE_LIMIT_MAX, so a route that wrongly shared the
// global counter would still be serving long after this route should have
// stopped -- and one that wrongly spent the global allowance would be caught by
// the arithmetic rather than by luck.
const TIGHT_MAX = 3;

describe('rate limiting', () => {
  let app: AppInstance;

  before(async () => {
    app = await startTestApp();

    // Registered here rather than in the app: the app has no per-route override
    // of its own, and the point of these tests is the behaviour the first one
    // added will depend on. Routes can be added until the instance is ready,
    // which inject() triggers.
    app.get(
      '/__tight',
      { config: { rateLimit: { max: TIGHT_MAX, timeWindow: '15 minutes' } } },
      async () => ({ ok: true }),
    );
  });

  beforeEach(async () => {
    // Clears the redis counters as well as the tables, so each test starts on a
    // full allowance regardless of what the previous one spent.
    await resetState(app);
  });

  after(async () => {
    await app.close();
  });

  // Sequential on purpose: the limiter counts requests, not concurrency.
  const spend = async (url: string, times: number) => {
    const statuses: number[] = [];

    for (let index = 0; index < times; index += 1) {
      // eslint-disable-next-line no-await-in-loop -- see above
      const response = await app.inject({ url });
      statuses.push(response.statusCode);
    }

    return statuses;
  };

  // Without this nothing asserts that the limiter limits. skipOnError is true,
  // so a store that throws -- a broken key, a bad reply, a refactor that drops
  // the redis call -- serves every request unlimited and fails no other test.
  test('the global limit rejects once the allowance is spent', async () => {
    const allowed = await spend('/v1/rooms', env.RATE_LIMIT_MAX);
    const rejected = await app.inject({ url: '/v1/rooms' });

    assert.deepEqual([...new Set(allowed)], [200], 'every request up to the max should be served');
    assert.equal(rejected.statusCode, 429);
  });

  // The counter is keyed per client, not per route, so an unlimited route spends
  // the same allowance as every other. This is what makes the override below a
  // separate counter rather than a subdivision of this one.
  test('the global allowance is shared across routes', async () => {
    await spend('/v1/rooms', env.RATE_LIMIT_MAX);

    const otherRoute = await app.inject({
      url: '/v1/rooms/00000000-0000-4000-8000-000000000000',
    });

    assert.equal(otherRoute.statusCode, 429, 'a different route should see the same spent counter');
  });

  // The regression these exist for: the store's child() returned the same
  // instance and keyed only on the client address, so a route with its own
  // limit shared one counter -- and one window -- with everything else.
  test('a route with its own limit does not spend the global counter', async () => {
    await spend('/v1/rooms', TIGHT_MAX + 1);

    const tight = await app.inject({ url: '/__tight' });

    assert.equal(tight.statusCode, 200, 'unrelated traffic must not lock out a stricter route');
  });

  test('a route with its own limit rejects at its own maximum', async () => {
    const allowed = await spend('/__tight', TIGHT_MAX);
    const rejected = await app.inject({ url: '/__tight' });

    assert.deepEqual([...new Set(allowed)], [200]);
    assert.equal(rejected.statusCode, 429);
  });

  // Asserted by leaving the global counter one short of its maximum, so the
  // override's traffic landing on it would push it over. A weaker version that
  // simply expects the next request to succeed passes either way, because
  // TIGHT_MAX requests do not come close to RATE_LIMIT_MAX on their own.
  test('a route with its own limit does not spend the global allowance', async () => {
    await spend('/v1/rooms', env.RATE_LIMIT_MAX - 1);
    await spend('/__tight', TIGHT_MAX);

    const lastAllowed = await app.inject({ url: '/v1/rooms' });
    const rejected = await app.inject({ url: '/v1/rooms' });

    assert.equal(lastAllowed.statusCode, 200, 'the override must not have been counted globally');
    assert.equal(rejected.statusCode, 429, 'the global allowance should be spent exactly now');
  });
});
