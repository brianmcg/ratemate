import type { Static } from 'typebox';
import { hotelBodySchema, hotelResponseSchema } from 'schemas';
import type { Hotel as HotelRow } from '@api/db/schema/index.js';
import { pageResponseSchema } from '@api/utils/index.js';

export { hotelBodySchema, hotelResponseSchema };

export type { HotelBody } from 'schemas';

// The annotated return type is load-bearing: serialization coerces rather than
// checks, so a null would be written as 0 or "" instead of failing.
export const toHotelResponse = (hotel: HotelRow): Static<typeof hotelResponseSchema> => ({
  ...hotel,
  createdAt: hotel.createdAt.toISOString(),
  updatedAt: hotel.updatedAt.toISOString(),
});

// A bare array cannot say whether more rows exist.
export const hotelListResponseSchema = pageResponseSchema(hotelResponseSchema);
