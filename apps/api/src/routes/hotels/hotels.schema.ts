import type { Static } from 'typebox';
import {
  ACCOUNT_TYPE,
  type AccountResource,
  hotelBodySchema,
  type HotelCollectionDocument,
  hotelCollectionDocumentSchema,
  type HotelDocument,
  hotelDocumentSchema,
  hotelQuerySchema,
  type HotelResource,
  HOTEL_TYPE,
} from 'schemas';
import { type AccountSummary, toAccountResource } from '@api/routes/users/users.schema.js';
import { selfLink } from '@api/utils/index.js';

export { hotelBodySchema, hotelCollectionDocumentSchema, hotelDocumentSchema, hotelQuerySchema };

export type { HotelBody } from 'schemas';

// What a read was asked to expand, straight off `?include=`. `undefined` is
// the default: the hotel's own columns and no join. The routes hand it down
// untouched rather than decoding it into a flag, so the one place a value is
// given a meaning is hotels.service.ts's select — which is where a second
// member of HOTEL_INCLUDES would be read too.
export type HotelInclude = Static<typeof hotelQuerySchema>['include'];

// A hotel, with the owner only a read that asked for one has selected.
// `owner` is users.schema.ts's own row shape, so the account a hotel reports
// and the account /v1/users reports cannot be selected differently.
export type HotelSummary = {
  id: string;
  ownerId: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
  owner?: AccountSummary;
};

// The annotated return type is load-bearing: serialization coerces rather than
// checks, so a null would be written as 0 or "" instead of failing. The owner's
// id is linkage, not an attribute, and is here whether or not the account was
// included — so a caller wanting only the id never pays for a join.
export const toHotelResource = (hotel: HotelSummary): HotelResource => ({
  type: HOTEL_TYPE,
  id: hotel.id,
  attributes: {
    name: hotel.name,
    createdAt: hotel.createdAt.toISOString(),
    updatedAt: hotel.updatedAt.toISOString(),
  },
  relationships: {
    owner: {
      data: { type: ACCOUNT_TYPE, id: hotel.ownerId },
      links: { related: selfLink(ACCOUNT_TYPE, hotel.ownerId) },
    },
  },
  links: { self: selfLink(HOTEL_TYPE, hotel.id) },
});

// One resource object per distinct owner. Forty hotels owned by three accounts
// carry three, which is the whole point of a compound document.
const includedOwners = (hotels: HotelSummary[]): AccountResource[] => {
  const owners = new Map<string, AccountResource>();

  for (const { owner } of hotels) {
    if (owner && !owners.has(owner.id)) {
      owners.set(owner.id, toAccountResource(owner));
    }
  }

  return [...owners.values()];
};

// `included` is spread rather than set to undefined, which
// exactOptionalPropertyTypes refuses — and an empty array would claim the
// caller asked for an expansion it did not.
export const toHotelDocument = (hotel: HotelSummary): HotelDocument => {
  const included = includedOwners([hotel]);

  return { data: toHotelResource(hotel), ...(included.length > 0 && { included }) };
};

export const toHotelCollectionDocument = (hotels: HotelSummary[]): HotelCollectionDocument => {
  const included = includedOwners(hotels);

  return {
    data: hotels.map((hotel) => toHotelResource(hotel)),
    ...(included.length > 0 && { included }),
  };
};
