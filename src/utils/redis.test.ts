// The describe() and test() functions from node:test both return promises the
// runner owns; awaiting them is not how the API is used, so the rule is off for
// this file rather than every call being prefixed with void.
/* eslint-disable @typescript-eslint/no-floating-promises -- see above */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { RedisClientType } from 'redis';
import { RedisClient } from '@api/utils/index.js';

// A stub rather than a real connection: the point is what the wrapper does
// with a reply shape redis would not normally produce, which cannot be
// provoked from a working server. The double assertion is confined here --
// node-redis' type is far too wide to implement, and only multi() is reached.
const clientReturning = (replies: unknown) =>
  ({
    multi: () => ({
      incr() {
        return this;
      },
      pExpire() {
        return this;
      },
      // eslint-disable-next-line @typescript-eslint/naming-convention -- mirrors node-redis' method name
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

  // Note that exec() is typed `any`, so nothing here is checked at compile
  // time. These
  // shapes would previously have been asserted into numbers and produced NaN
  // inside the rate limiter -- a limiter that silently stops limiting.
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
