/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { RedisClientType } from 'redis';
import { RedisClient } from '@api/utils/index.js';

// A reply shape redis would not produce cannot be provoked from a working
// server. The double assertion is confined here; only multi() is reached.
const clientReturning = (replies: unknown) =>
  ({
    multi: () => ({
      incr() {
        return this;
      },
      pExpire() {
        return this;
      },
      // eslint-disable-next-line @typescript-eslint/naming-convention -- mirrors the redis client's method name
      pTTL() {
        return this;
      },
      exec: async () => replies,
    }),
  }) as unknown as RedisClientType;

describe('RedisClient.incrementInWindow', () => {
  test('returns the counter and remaining window from a well-formed reply', async () => {
    const client = new RedisClient(clientReturning([7, 1, 59_000]));

    assert.deepEqual(await client.incrementInWindow('ratelimit:1.2.3.4', 60_000), {
      current: 7,
      ttl: 59_000,
    });
  });

  // Nothing here is checked at compile time: exec() is typed `any`.
  for (const [label, replies] of [
    ['a string counter', ['7', 1, 59_000]],
    ['a null ttl', [7, 1, null]],
    ['an empty reply', []],
    ['a short reply', [7]],
  ] as const) {
    test(`rejects ${label}`, async () => {
      const client = new RedisClient(clientReturning(replies));

      await assert.rejects(
        async () => client.incrementInWindow('ratelimit:1.2.3.4', 60_000),
        (error: unknown) => {
          assert.ok(error instanceof TypeError);
          assert.match(error.message, /expected numbers/v);
          return true;
        },
      );
    });
  }
});
