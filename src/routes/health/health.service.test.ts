// The describe() and test() functions from node:test both return promises the
// runner owns; awaiting them is not how the API is used, so the rule is off for
// this file rather than every call being prefixed with void.
/* eslint-disable @typescript-eslint/no-floating-promises -- see above */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkPostgres, checkRedis } from './health.service.js';
import type { Database } from '@api/db/index.js';
import type { RedisClient } from '@api/utils/index.js';

// Stubs rather than real connections: the behaviour under test is a dependency
// that accepts the work and then never answers, which cannot be provoked from a
// working server. The live round trip is covered by health.test.ts.
const neverSettles = async () =>
  new Promise<never>(() => {
    // Deliberately never resolves or rejects.
  });

// Mirrors what postgres.js hands back: a promise carrying cancel(). It has to
// be returned synchronously, because the caller reads cancel() off the query
// before awaiting it.
const stubDatabase = (onCancel: () => void) =>
  ({
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- the query object must be returned synchronously, not wrapped in another promise
    $client: () => Object.assign(neverSettles(), { cancel: onCancel }),
  }) as unknown as Database;

const stubRedis = (ping: () => Promise<void>) => ({ ping }) as unknown as RedisClient;

describe('health service', () => {
  // The regression this exists for. Racing alone answered on time and let the
  // query run on, holding its pooled connection through the outage. Awaiting a
  // cancellable query alone answered only once the cancellation was delivered
  // -- over the same connection already in trouble. It has to do both.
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
