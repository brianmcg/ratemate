import { z } from 'zod';
import type { Room } from '@api/db/schema/index.js';
import { paginationQuerySchema } from '@api/utils/index.js';

// `hotelId` is present only where these routes are mounted under a prefix that
// carries it -- the admin surface. The tenant mount has no such segment, so it
// is absent there and the resolver never looks at it. Declared so that when it
// IS present it is validated rather than trusted.
export const roomParametersSchema = z.object({
  id: z.uuid(),
  hotelId: z.uuid().optional(),
});

export const roomCollectionParametersSchema = z.object({
  hotelId: z.uuid().optional(),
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

export const roomListQuerySchema = paginationQuerySchema;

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

// Shared with the admin surface, alongside the schema it satisfies.
export const toRoomResponse = (room: Room) => ({
  ...room,
  createdAt: room.createdAt.toISOString(),
  updatedAt: room.updatedAt.toISOString(),
});
