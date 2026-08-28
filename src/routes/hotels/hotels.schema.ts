import { z } from 'zod';

export const idParametersSchema = z.object({
  id: z.uuid(),
});

export const hotelBodySchema = z
  .object({
    name: z.string().trim().min(1).max(256),
  })
  .strict();

export const hotelUpdateBodySchema = hotelBodySchema
  .partial()
  .refine((body) => Object.keys(body).length > 0, {
    message: 'At least one field must be provided',
  });

export const hotelListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const hotelResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

// A bare array cannot say whether more rows exist.
export const hotelListResponseSchema = z.object({
  items: z.array(hotelResponseSchema),
  total: z.number().int().nonnegative(),
});

export type HotelListQuery = z.infer<typeof hotelListQuerySchema>;
export type HotelBody = z.infer<typeof hotelBodySchema>;
export type HotelUpdateBody = z.infer<typeof hotelUpdateBodySchema>;
