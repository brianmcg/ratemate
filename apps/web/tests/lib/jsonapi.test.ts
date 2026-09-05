import type { AccountCollectionDocument, HotelCollectionDocument, HotelDocument } from 'schemas';
import { describe, expect, it } from 'vitest';
import { accountsFrom, hotelFrom, hotelsFrom, hotelsWithOwnerFrom } from '@/lib/jsonapi';

const ownerResource = (id: string, name: string) => ({
  type: 'users' as const,
  id,
  attributes: {
    email: `${name.toLowerCase()}@example.com`,
    name,
    role: 'user' as const,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  links: { self: `/v1/users/${id}` },
});

// A collection document always carries its own links; `next` is null at the end.
const lastPage = { self: '/v1/hotels', next: null };

const hotelResource = (id: string, ownerId: string, name: string) => ({
  type: 'hotels' as const,
  id,
  attributes: {
    name,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  relationships: {
    owner: {
      data: { type: 'users' as const, id: ownerId },
      links: { related: `/v1/users/${ownerId}` },
    },
  },
  links: { self: `/v1/hotels/${id}` },
});

describe('deserializing a document', () => {
  it('flattens attributes and reads the owner id off the linkage', () => {
    const document: HotelDocument = { data: hotelResource('h1', 'u1', 'Seaview') };

    expect(hotelFrom(document)).toEqual({
      id: 'h1',
      ownerId: 'u1',
      name: 'Seaview',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
  });

  // Without the include there is no account to attach, and the flat hotel MUST
  // say so rather than carry a half-built one.
  it('leaves the owner absent when the document included none', () => {
    const document: HotelDocument = { data: hotelResource('h1', 'u1', 'Seaview') };

    expect(hotelFrom(document).owner).toBeUndefined();
  });

  // `included` is one flat array for the whole document, so an owner is found by
  // the identity its hotel points at — never by position in the array.
  it('resolves each hotel against the right included owner', () => {
    const document: HotelCollectionDocument = {
      data: [hotelResource('h1', 'u2', 'Seaview'), hotelResource('h2', 'u1', 'Hillside')],
      included: [ownerResource('u1', 'First'), ownerResource('u2', 'Second')],
      links: lastPage,
    };

    expect(hotelsFrom(document).map((hotel) => [hotel.id, hotel.owner?.name])).toEqual([
      ['h1', 'Second'],
      ['h2', 'First'],
    ]);
  });

  // Forty hotels owned by three accounts carry three, which is the whole point
  // of a compound document.
  it('gives every hotel sharing an owner the same account', () => {
    const document: HotelCollectionDocument = {
      data: [hotelResource('h1', 'u1', 'Seaview'), hotelResource('h2', 'u1', 'Hillside')],
      included: [ownerResource('u1', 'First')],
      links: lastPage,
    };

    const [first, second] = hotelsFrom(document);

    expect(first?.owner).toEqual(second?.owner);
    expect(first?.owner?.name).toBe('First');
  });

  it('flattens a collection of accounts', () => {
    const document: AccountCollectionDocument = {
      data: [ownerResource('u1', 'First'), ownerResource('u2', 'Second')],
      links: { self: '/v1/users', next: null },
    };

    expect(accountsFrom(document)).toEqual([
      {
        id: 'u1',
        email: 'first@example.com',
        name: 'First',
        role: 'user',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'u2',
        email: 'second@example.com',
        name: 'Second',
        role: 'user',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
  });
});

// A server that ignored the include would otherwise reach the table as a row of
// undefined names, with nothing saying why.
describe('a document that ignored the include', () => {
  it('fails rather than handing back a hotel with no owner', () => {
    const document: HotelCollectionDocument = {
      data: [hotelResource('h1', 'u1', 'Seaview')],
      links: lastPage,
    };

    expect(() => hotelsWithOwnerFrom(document)).toThrow(/without the owner/);
  });
});
