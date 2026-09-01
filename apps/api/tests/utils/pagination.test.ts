/* oxlint-disable typescript/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { describe, test } from 'node:test';
import { decodeCursor, encodeCursor } from '@api/utils/index.js';

describe('cursors', () => {
  const at = new Date('2026-08-29T10:02:02.719Z');
  const id = '7a8e47eb-2cbf-4a6a-baa5-af0829dc14cd';

  test('a cursor round-trips its position', () => {
    const decoded = decodeCursor('hotels', encodeCursor('hotels', { createdAt: at, id }));

    assert.equal(decoded?.createdAt.toISOString(), at.toISOString());
    assert.equal(decoded?.id, id);
  });

  // Opaque, so the sort key can change later without breaking a client that
  // decided to read it.
  test('a cursor is opaque, not the values in the clear', () => {
    const cursor = encodeCursor('hotels', { createdAt: at, id });

    assert.doesNotMatch(cursor, /2026-08-29/v);
    assert.doesNotMatch(cursor, new RegExp(id, 'v'));
  });

  test('undefined means the first page', () => {
    assert.equal(decodeCursor('hotels', undefined), undefined);
  });

  // A cursor from another list decodes cleanly, so it MUST be rejected by name or
  // it returns a plausible page from the wrong collection.
  test('a cursor from another collection is refused', () => {
    const fromUsers = encodeCursor('users', { createdAt: at, id });

    assert.throws(
      () => decodeCursor('hotels', fromUsers),
      (error: unknown) => (error as { code?: string }).code === 'ERR_INVALID_CURSOR',
    );
  });

  test('a cursor is accepted by the collection that issued it', () => {
    const fromUsers = encodeCursor('users', { createdAt: at, id });

    assert.equal(decodeCursor('users', fromUsers)?.id, id);
  });

  // Only `c`, `t` and `i` are read, so a fourth key changes nothing today. A
  // cursor carrying one is not a cursor this API issued.
  test('a cursor carrying an unknown key is refused', () => {
    const payload = JSON.stringify({ c: 'hotels', t: at.toISOString(), i: id, v: 2 });
    const forged = Buffer.from(payload).toString('base64url');

    assert.throws(
      () => decodeCursor('hotels', forged),
      (error: unknown) => (error as { code?: string }).code === 'ERR_INVALID_CURSOR',
    );
  });

  // A cursor is client input and MUST NOT reach a query half-parsed.
  for (const bad of [
    'not-base64!!',
    'aGVsbG8=',
    Buffer.from('{"t":"nonsense","i":"x"}').toString('base64url'),
    '',
  ]) {
    test(`a malformed cursor is rejected: ${JSON.stringify(bad)}`, () => {
      assert.throws(
        () => decodeCursor('hotels', bad),
        (error: unknown) => (error as { code?: string }).code === 'ERR_INVALID_CURSOR',
      );
    });
  }
});
