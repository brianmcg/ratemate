import { z } from 'zod';
import type { Hotel } from '@api/db/schema/index.js';
import { pageResponseSchema } from '@api/utils/index.js';
// Strict, and carrying no id: the caller's hotel is addressed by who they are,
// never by a value they supply.
export const hotelBodySchema = z
  .object({
    name: z.string().trim().min(1).max(256),
  })
  .strict();

export const hotelResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export type HotelBody = z.infer<typeof hotelBodySchema>;

// Lives with the schema it produces, so the mapper and the contract it must
// satisfy cannot drift apart. Shared with the admin surface: the shape of a
// hotel MUST NOT differ by who is asking for it.
export const toHotelResponse = (hotel: Hotel) => ({
  ...hotel,
  createdAt: hotel.createdAt.toISOString(),
  updatedAt: hotel.updatedAt.toISOString(),
});

// A bare array cannot say whether more rows exist.
export const hotelListResponseSchema = pageResponseSchema(hotelResponseSchema);
