import { z } from 'zod';

export const idParametersSchema = z.object({
  id: z.uuid(),
});

// No hotel id, and strict: the hotel comes from the session, so a body naming
// one is a request the API refuses to interpret rather than one it ignores.
export const roomBodySchema = z
  .object({
    number: z.number().int().positive(),
    beds: z.number().int().positive(),
  })
  .strict();

export const roomUpdateBodySchema = roomBodySchema
  .partial()
  .refine((body) => Object.keys(body).length > 0, {
    message: 'At least one field must be provided',
  });

// Strict for the same reason as the body: ?hotelId= MUST be a 400, not a
// parameter that is quietly dropped.
export const roomListQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict();

// The hotel id is reported, not accepted. It is always the caller's own.
export const roomResponseSchema = z.object({
  id: z.uuid(),
  hotelId: z.uuid(),
  number: z.number().int(),
  beds: z.number().int(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

// A bare array cannot say whether more rows exist.
export const roomListResponseSchema = z.object({
  items: z.array(roomResponseSchema),
  total: z.number().int().nonnegative(),
});

export type RoomListQuery = z.infer<typeof roomListQuerySchema>;
export type RoomBody = z.infer<typeof roomBodySchema>;
export type RoomUpdateBody = z.infer<typeof roomUpdateBodySchema>;
