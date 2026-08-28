import { z } from 'zod';

export const idParametersSchema = z.object({
  id: z.uuid(),
});

export const roomBodySchema = z
  .object({
    hotelId: z.uuid(),
    number: z.number().int().positive(),
    beds: z.number().int().positive(),
  })
  .strict();

export const roomUpdateBodySchema = roomBodySchema
  .partial()
  .refine((body) => Object.keys(body).length > 0, {
    message: 'At least one field must be provided',
  });

export const roomListQuerySchema = z.object({
  hotelId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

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
