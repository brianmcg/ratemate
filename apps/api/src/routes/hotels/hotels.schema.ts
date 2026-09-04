import type { Static } from 'typebox';
import {
  ACCOUNT_TYPE,
  type AccountResource,
  type HotelCreateDocument,
  hotelCreateDocumentSchema,
  type HotelCollectionDocument,
  hotelCollectionDocumentSchema,
  hotelCollectionQuerySchema,
  type HotelDocument,
  hotelDocumentSchema,
  hotelQuerySchema,
  type HotelBody,
  type HotelPatch,
  type HotelResource,
  type HotelUpdateDocument,
  hotelUpdateDocumentSchema,
  HOTEL_TYPE,
} from 'schemas';
import { type AccountSummary, toAccountResource } from '@api/routes/users/users.schema.js';
import { selfLink } from '@api/utils/index.js';

export {
  hotelCollectionDocumentSchema,
  hotelCollectionQuerySchema,
  hotelCreateDocumentSchema,
  hotelDocumentSchema,
  hotelQuerySchema,
  hotelUpdateDocumentSchema,
};

export type { HotelBody, HotelPatch };

// The document flattened into what the service already takes. The owner arrives
// as linkage, which is where JSON:API puts a foreign key, and becomes the plain
// id a column is written from.
export const toHotelBody = (data: HotelCreateDocument['data']): HotelBody => ({
  ...data.attributes,
  ...(data.relationships && { ownerId: data.relationships.owner.data.id }),
});

// The same, for a partial edit. `attributes` is optional on a PATCH, so an
// absent one spreads nothing and the name is left as it is — which is what
// distinguishes this from the create above.
export const toHotelPatch = (data: HotelUpdateDocument['data']): HotelPatch => ({
  ...data.attributes,
  ...(data.relationships && { ownerId: data.relationships.owner.data.id }),
});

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
// caller asked for an expansion it did not. One hotel has one owner, so there
// is nothing here to deduplicate.
export const toHotelDocument = (hotel: HotelSummary): HotelDocument => ({
  data: toHotelResource(hotel),
  ...(hotel.owner && { included: [toAccountResource(hotel.owner)] }),
});

export const toHotelCollectionDocument = (
  hotels: HotelSummary[],
  links: HotelCollectionDocument['links'],
): HotelCollectionDocument => {
  const included = includedOwners(hotels);

  return {
    data: hotels.map((hotel) => toHotelResource(hotel)),
    ...(included.length > 0 && { included }),
    links,
  };
};
