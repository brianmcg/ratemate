/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkPostgres, checkRedis } from '@api/routes/health/health.service.js';
import type { Database } from '@api/db/index.js';
import type { RedisClient } from '@api/utils/index.js';

// A dependency that accepts work and never answers cannot be provoked from a
// working server. health.test.ts covers the live round trip.
const neverSettles = async () =>
  new Promise<never>(() => {
    // Deliberately never resolves or rejects.
  });

// Mirrors postgres.js: a promise carrying cancel(). It MUST be returned
// synchronously, because the caller reads cancel() before awaiting.
const stubDatabase = (onCancel: () => void) =>
  ({
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- the query object must be returned synchronously, not wrapped in another promise
    $client: () => Object.assign(neverSettles(), { cancel: onCancel }),
  }) as unknown as Database;

const stubRedis = (ping: () => Promise<void>) => ({ ping }) as unknown as RedisClient;

describe('health service', () => {
  // Regression: racing alone left the query running; awaiting alone waited on
  // a cancellation crossing the same broken connection.
  test('a postgres check that never answers is cancelled and reports down', async () => {
    let wasCancelled = false;
    const database = stubDatabase(() => {
      wasCancelled = true;
    });

    const started = Date.now();
    const isUp = await checkPostgres(database);
    const elapsed = Date.now() - started;

    assert.equal(isUp, false, 'a dependency that never answers is not up');
    assert.ok(wasCancelled, 'the abandoned query must be cancelled, not merely dropped');
    assert.ok(elapsed < 4000, `must answer on its own deadline, took ${elapsed}ms`);
  });

  test('a redis check that never answers reports down', async () => {
    assert.equal(await checkRedis(stubRedis(neverSettles)), false);
  });

  test('a check that rejects reports down rather than throwing', async () => {
    const rejecting = async () => {
      throw new Error('connection refused');
    };

    assert.equal(await checkRedis(stubRedis(rejecting)), false);
  });
});
