import { type Static, Type } from 'typebox';
import type { Hotel } from '@api/db/schema/index.js';
import { pageResponseSchema } from '@api/utils/index.js';

// Strict, and carrying no id: the caller's hotel is addressed by who they are,
// never by a value they supply.
//
// The `pattern` refuses a name with no non-whitespace character. Refusing is
// all a schema can do: JSON Schema validates but cannot rewrite a value, so
// hotels.service.ts trims on write.
export const hotelBodySchema = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 256, pattern: String.raw`\S` }),
  },
  { additionalProperties: false },
);

export const hotelResponseSchema = Type.Object({
  id: Type.String({ format: 'uuid' }),
  name: Type.String(),
  createdAt: Type.String({ format: 'date-time' }),
  updatedAt: Type.String({ format: 'date-time' }),
});

export type HotelBody = Static<typeof hotelBodySchema>;

// Lives with the schema it produces, so the mapper and the contract it must
// satisfy cannot drift apart. Shared with the admin surface: the shape of a
// hotel MUST NOT differ by who is asking for it.
//
// The return type is the schema's own. Serialization coerces rather than
// checks, so a null would be written as 0 or an empty string. This annotation
// is what refuses one.
export const toHotelResponse = (hotel: Hotel): Static<typeof hotelResponseSchema> => ({
  ...hotel,
  createdAt: hotel.createdAt.toISOString(),
  updatedAt: hotel.updatedAt.toISOString(),
});

// A bare array cannot say whether more rows exist.
export const hotelListResponseSchema = pageResponseSchema(hotelResponseSchema);
