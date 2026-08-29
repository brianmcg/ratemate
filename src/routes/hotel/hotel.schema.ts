import { z } from 'zod';

// Strict, and carrying no id: the caller's hotel is addressed by who they are,
// never by a value they supply.
export const hotelBodySchema = z
  .object({
    name: z.string().trim().min(1).max(256),
  })
  .strict();

export const hotelUpdateBodySchema = hotelBodySchema;

export const hotelResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export type HotelBody = z.infer<typeof hotelBodySchema>;
