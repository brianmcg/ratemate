import { z } from 'zod';
import { hotelResponseSchema } from '@api/routes/hotels/hotels.schema.js';

export const hotelParametersSchema = z.object({
  hotelId: z.uuid(),
});

export const roomParametersSchema = z.object({
  hotelId: z.uuid(),
  id: z.uuid(),
});

// Named separately so the nesting stays shallow, and so the shape an operator
// sees is stated in one place: no password hash, ever.
const accountSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  role: z.string(),
  hotelId: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const userListResponseSchema = z.object({
  items: z.array(accountSchema),
  total: z.number().int().nonnegative(),
});

export const hotelBodySchema = z
  .object({
    name: z.string().trim().min(1).max(256),
  })
  .strict();

// Built from the tenant surface's definition rather than restated: the shape
// of a hotel MUST NOT differ by who is asking.
export const hotelListResponseSchema = z.object({
  items: z.array(hotelResponseSchema),
  total: z.number().int().nonnegative(),
});

export type HotelBody = z.infer<typeof hotelBodySchema>;
