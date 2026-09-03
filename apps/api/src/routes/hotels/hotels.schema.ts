import type { Static } from 'typebox';
import {
  hotelBodySchema,
  hotelQuerySchema,
  hotelResponseSchema,
  listResponseSchema,
} from 'schemas';
import { type AccountSummary, toAccountResponse } from '@api/routes/users/users.schema.js';

export { hotelBodySchema, hotelQuerySchema, hotelResponseSchema };

export type { HotelBody } from 'schemas';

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
// checks, so a null would be written as 0 or "" instead of failing. `owner` is
// spread rather than set to undefined, which exactOptionalPropertyTypes refuses.
export const toHotelResponse = (hotel: HotelSummary): Static<typeof hotelResponseSchema> => ({
  id: hotel.id,
  ownerId: hotel.ownerId,
  ...(hotel.owner && { owner: toAccountResponse(hotel.owner) }),
  name: hotel.name,
  createdAt: hotel.createdAt.toISOString(),
  updatedAt: hotel.updatedAt.toISOString(),
});

export const hotelListResponseSchema = listResponseSchema(hotelResponseSchema);
