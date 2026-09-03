import type { Static } from 'typebox';
import { hotelBodySchema, hotelResponseSchema, type Role } from 'schemas';
import { pageResponseSchema } from '@api/utils/index.js';

export { hotelBodySchema, hotelResponseSchema };

export type { HotelBody } from 'schemas';

// A hotel with the owner its response embeds, which is what every read here
// selects. Mirrors users.schema.ts's AccountSummary: `role` is Drizzle's plain
// varchar, narrowed by the mapper below.
export type HotelSummary = {
  id: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
  owner: { id: string; name: string; email: string; role: string };
};

// The annotated return type is load-bearing: serialization coerces rather than
// checks, so a null would be written as 0 or "" instead of failing.
export const toHotelResponse = (hotel: HotelSummary): Static<typeof hotelResponseSchema> => ({
  ...hotel,
  owner: {
    ...hotel.owner,
    // HotelSummary.owner.role mirrors Drizzle's plain-string column; users.ts's
    // CHECK constraint is what actually guarantees these two values.
    role: hotel.owner.role as Role,
  },
  createdAt: hotel.createdAt.toISOString(),
  updatedAt: hotel.updatedAt.toISOString(),
});

// A bare array cannot say whether more rows exist.
export const hotelListResponseSchema = pageResponseSchema(hotelResponseSchema);
