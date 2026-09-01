import { type Static, Type } from 'typebox';
import type { Hotel } from '@api/db/schema/index.js';
import { pageResponseSchema } from '@api/utils/index.js';

// Carries no id: the caller's hotel is addressed by who they are. `pattern`
// refuses an all-whitespace name, which is all a schema can do; the service trims.
// `ownerId` is only ever read for a caller with MANAGE_ANY_HOTEL — see hotels.routes.ts.
export const hotelBodySchema = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 256, pattern: String.raw`\S` }),
    ownerId: Type.Optional(Type.String({ format: 'uuid' })),
  },
  { additionalProperties: false },
);

export const hotelResponseSchema = Type.Object(
  {
    id: Type.String({ format: 'uuid' }),
    ownerId: Type.String({ format: 'uuid' }),
    name: Type.String(),
    createdAt: Type.String({ format: 'date-time' }),
    updatedAt: Type.String({ format: 'date-time' }),
  },
  { description: 'A hotel, in the one shape both its owner and the operator read.' },
);

export type HotelBody = Static<typeof hotelBodySchema>;

// The annotated return type is load-bearing: serialization coerces rather than
// checks, so a null would be written as 0 or "" instead of failing.
export const toHotelResponse = (hotel: Hotel): Static<typeof hotelResponseSchema> => ({
  ...hotel,
  createdAt: hotel.createdAt.toISOString(),
  updatedAt: hotel.updatedAt.toISOString(),
});

// A bare array cannot say whether more rows exist.
export const hotelListResponseSchema = pageResponseSchema(hotelResponseSchema);
