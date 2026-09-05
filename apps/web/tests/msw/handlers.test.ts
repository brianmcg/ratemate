import { PAGE_SIZE_MAX } from 'schemas';
import { describe, expect, it } from 'vitest';
import { collectionDocument } from '@tests/msw/handlers';

const rows = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `r${index}` }));

describe('collectionDocument', () => {
  it('refuses a page apps/api could not answer', () => {
    expect(() => collectionDocument(rows(PAGE_SIZE_MAX + 1), { self: '/v1/users' })).toThrow(
      /PAGE_SIZE_MAX/,
    );
  });

  it('allows a page at the cap', () => {
    expect(collectionDocument(rows(PAGE_SIZE_MAX), { self: '/v1/users' }).data).toHaveLength(
      PAGE_SIZE_MAX,
    );
  });

  // `next: null` is the last page saying so, not the absence of an opinion —
  // an infinite query reads it to stop.
  it('always carries links, so a fixture cannot omit what the client reads', () => {
    expect(collectionDocument(rows(1), { self: '/v1/users' }).links).toEqual({
      self: '/v1/users',
      next: null,
    });
  });

  // Absent rather than empty: an empty array would claim the caller asked for
  // an expansion it did not, which is the rule apps/api's own serializer keeps.
  it('omits included when there is nothing to include', () => {
    expect(collectionDocument(rows(1), { self: '/v1/hotels' })).not.toHaveProperty('included');
  });
});
