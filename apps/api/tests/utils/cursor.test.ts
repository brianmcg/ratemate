/* oxlint-disable typescript/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ERROR_CODES } from 'schemas';
import { paginate } from '@api/utils/index.js';

const rows = [
  { createdAt: new Date('2026-01-02T00:00:00.000Z'), id: '11111111-1111-4111-8111-111111111111' },
  { createdAt: new Date('2026-01-01T00:00:00.000Z'), id: '22222222-2222-4222-8222-222222222222' },
];

// The token `links.next` carries, read back out of the link the way a client
// that only ever echoes one would.
const mintCursor = (filters: Record<string, string | undefined>): string => {
  const { page } = paginate({ 'page[size]': 1 }, filters);
  const { links } = page(rows, '/v1/things');

  assert.ok(links.next, 'a page with a row to spare MUST mint a cursor');

  return String(new URL(links.next, 'http://links.invalid').searchParams.get('page[cursor]'));
};

const replay = (cursor: string, filters: Record<string, string | undefined>) =>
  paginate({ 'page[cursor]': cursor }, filters);

describe('a cursor and the filters it was minted under', () => {
  test('replays under the same filters', () => {
    const cursor = mintCursor({ name: 'seaview' });

    assert.equal(replay(cursor, { name: 'seaview' }).seek.after?.id, rows[0]?.id);
  });

  test('is refused under a different value for the same filter', () => {
    const cursor = mintCursor({ name: 'seaview' });

    assert.throws(() => replay(cursor, { name: 'hillside' }), {
      code: ERROR_CODES.CURSOR_STALE,
    });
  });

  test('is refused under a filter that was not set when it was minted', () => {
    const cursor = mintCursor({});

    assert.throws(() => replay(cursor, { name: 'seaview' }), { code: ERROR_CODES.CURSOR_STALE });
  });

  // The canonical string MUST be injective, or two different filter sets share
  // one and a stale cursor seeks validly into the wrong result set. Joining
  // `key=value` pairs on `&` is not: a value may contain either separator.
  test('is refused when another filter set could flatten to the same text', () => {
    const cursor = mintCursor({ name: 'seaview&role=admin' });

    assert.throws(() => replay(cursor, { name: 'seaview', role: 'admin' }), {
      code: ERROR_CODES.CURSOR_STALE,
    });
  });

  // The same collision from the other side: a separator in a key rather than
  // in a value flattens two filters into what one of them says on its own.
  test('is refused when a filter name could flatten to the same text', () => {
    const cursor = mintCursor({ name: 'seaview', 'role&size': '2' });

    assert.throws(() => replay(cursor, { name: 'seaview&role', size: '2' }), {
      code: ERROR_CODES.CURSOR_STALE,
    });
  });

  // The two codes are deliberately distinct, so a cursor that is malformed
  // *and* replayed under other filters MUST report the malformation: a client
  // told it is stale would restart its paging, which fixes nothing.
  test('a malformed timestamp is reported as malformed, not as stale', () => {
    const forged = Buffer.from(
      JSON.stringify({ t: 'not-a-date', i: rows[0]?.id, f: 'whatever' }),
    ).toString('base64url');

    assert.throws(() => replay(forged, { name: 'seaview' }), {
      code: ERROR_CODES.INVALID_CURSOR,
    });
  });

  test('a token this API did not issue is refused before any filter is compared', () => {
    assert.throws(() => replay('not-a-cursor', { name: 'seaview' }), {
      code: ERROR_CODES.INVALID_CURSOR,
    });
  });
});
