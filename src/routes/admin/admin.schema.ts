import { z } from 'zod';

export const hotelParametersSchema = z.object({
  hotelId: z.uuid(),
});

export const hotelListQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict();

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

export const hotelResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const hotelListResponseSchema = z.object({
  items: z.array(hotelResponseSchema),
  total: z.number().int().nonnegative(),
});

export type HotelListQuery = z.infer<typeof hotelListQuerySchema>;
export type HotelBody = z.infer<typeof hotelBodySchema>;
