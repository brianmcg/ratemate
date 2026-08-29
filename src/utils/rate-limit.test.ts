/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { AppInstance } from '@api/app.js';
import { resetState, startTestApp } from '@api/test/helpers.js';
import { env } from '@api/utils/index.js';

// Far below RATE_LIMIT_MAX, so a shared counter shows up as an arithmetic
// difference rather than by luck.
const TIGHT_MAX = 3;

describe('rate limiting', () => {
  let app: AppInstance;

  before(async () => {
    app = await startTestApp();

    // The app has no per-route override of its own. Routes MAY be added until
    // inject() readies the instance.
    app.get(
      '/__tight',
      { config: { rateLimit: { max: TIGHT_MAX, timeWindow: '15 minutes' } } },
      async () => ({ ok: true }),
    );

    // Anonymous, and on the global allowance. Borrowing an application route
    // would tie this suite to whatever that route comes to require.
    app.get('/__plain', async () => ({ ok: true }));
    app.get('/__plain/other', async () => ({ ok: true }));
  });

  beforeEach(async () => {
    // Clears the redis counters, so each test starts on a full allowance.
    await resetState(app);
  });

  after(async () => {
    await app.close();
  });

  // Sequential: the limiter counts requests, not concurrency.
  const spend = async (url: string, times: number) => {
    const statuses: number[] = [];

    for (let index = 0; index < times; index += 1) {
      // eslint-disable-next-line no-await-in-loop -- sequential on purpose
      const response = await app.inject({ url });
      statuses.push(response.statusCode);
    }

    return statuses;
  };

  // Nothing else asserts the limiter limits: skipOnError is true, so a broken
  // store serves every request unlimited.
  test('the global limit rejects once the allowance is spent', async () => {
    const allowed = await spend('/__plain', env.RATE_LIMIT_MAX);
    const rejected = await app.inject({ url: '/__plain' });

    assert.deepEqual([...new Set(allowed)], [200], 'every request up to the max should be served');
    assert.equal(rejected.statusCode, 429);
  });

  // Keyed per client, not per route.
  test('the global allowance is shared across routes', async () => {
    await spend('/__plain', env.RATE_LIMIT_MAX);

    const otherRoute = await app.inject({ url: '/__plain/other' });

    assert.equal(otherRoute.statusCode, 429, 'a different route should see the same spent counter');
  });

  // Regression: child() returned the same instance, keyed only on the client
  // address, so an overridden route shared one counter and one window.
  test('a route with its own limit does not spend the global counter', async () => {
    await spend('/__plain', TIGHT_MAX + 1);

    const tight = await app.inject({ url: '/__tight' });

    assert.equal(tight.statusCode, 200, 'unrelated traffic must not lock out a stricter route');
  });

  test('a route with its own limit rejects at its own maximum', async () => {
    const allowed = await spend('/__tight', TIGHT_MAX);
    const rejected = await app.inject({ url: '/__tight' });

    assert.deepEqual([...new Set(allowed)], [200]);
    assert.equal(rejected.statusCode, 429);
  });

  // Leaves the global counter one short, so the override's traffic would push
  // it over. Expecting the next request to succeed passes either way.
  test('a route with its own limit does not spend the global allowance', async () => {
    await spend('/__plain', env.RATE_LIMIT_MAX - 1);
    await spend('/__tight', TIGHT_MAX);

    const lastAllowed = await app.inject({ url: '/__plain' });
    const rejected = await app.inject({ url: '/__plain' });

    assert.equal(lastAllowed.statusCode, 200, 'the override must not have been counted globally');
    assert.equal(rejected.statusCode, 429, 'the global allowance should be spent exactly now');
  });
});
