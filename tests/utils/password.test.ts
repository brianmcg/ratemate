/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hashPassword, verifyDummy, verifyPassword } from '@api/utils/password.js';

describe('password hashing', () => {
  test('a hash is not the password, and does not contain it', async () => {
    const hash = await hashPassword('correct horse battery staple');

    assert.notEqual(hash, 'correct horse battery staple');
    assert.ok(!hash.includes('correct horse'));
  });

  // Argon2id, not argon2i or argon2d. The variant is in the encoded prefix.
  test('hashes with argon2id', async () => {
    const hash = await hashPassword('a password');

    assert.ok(hash.startsWith('$argon2id$'), `unexpected variant: ${hash.slice(0, 20)}`);
  });

  // A shared salt would let one rainbow table cover every account.
  test('the same password hashes differently every time', async () => {
    const first = await hashPassword('a password');
    const second = await hashPassword('a password');

    assert.notEqual(first, second);
  });

  test('the correct password verifies', async () => {
    const hash = await hashPassword('a password');

    assert.equal(await verifyPassword(hash, 'a password'), true);
  });

  test('a wrong password does not verify', async () => {
    const hash = await hashPassword('a password');

    assert.equal(await verifyPassword(hash, 'not the password'), false);
  });

  test('a near-miss does not verify', async () => {
    const hash = await hashPassword('a password');

    assert.equal(await verifyPassword(hash, 'a passwore'), false);
  });

  // A corrupted column MUST fail the login, not crash the request into a 500.
  test('a malformed stored hash returns false rather than throwing', async () => {
    assert.equal(await verifyPassword('not a hash at all', 'a password'), false);
  });

  // Cost is the whole point: an unknown email MUST NOT answer faster than a
  // wrong password. Argon2 at these parameters takes about 10ms, so a 1ms floor
  // is a wide margin that still catches this being replaced by a no-op. Load
  // only makes it slower, so the flaky direction is safe.
  test('verifyDummy spends real work, so an unknown email is not the faster path', async () => {
    const start = performance.now();

    await verifyDummy();

    assert.ok(performance.now() - start > 1, 'verifyDummy MUST NOT become a no-op');
  });
});
