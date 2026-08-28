/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { AppInstance } from '@api/app.js';
import { resetState, startTestApp } from '@api/test/helpers.js';
import type { ReadyResponse } from '@api/test/types.js';

describe('health routes', () => {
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

  test('liveness answers without touching a dependency', async () => {
    const response = await app.inject({ url: '/health/live' });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json<{ status: string }>(), { status: 'ok' });
  });

  test('readiness reports both dependencies when they are up', async () => {
    const response = await app.inject({ url: '/health/ready' });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json<ReadyResponse>(), {
      status: 'ok',
      postgres: 'up',
      redis: 'up',
    });
  });

  test('health is outside the version prefix', async () => {
    const response = await app.inject({ url: '/v1/health/live' });

    assert.equal(response.statusCode, 404);
  });

  // A throttled probe returns 429, which reads as unhealthy.
  test('health is exempt from rate limiting', async () => {
    const statuses: number[] = [];

    for (let index = 0; index < 120; index += 1) {
      // eslint-disable-next-line no-await-in-loop -- the limiter counts requests, not concurrency
      const response = await app.inject({ url: '/health/live' });
      statuses.push(response.statusCode);
    }

    assert.deepEqual(
      [...new Set(statuses)],
      [200],
      '120 probes should all succeed regardless of RATE_LIMIT_MAX',
    );
  });
});
