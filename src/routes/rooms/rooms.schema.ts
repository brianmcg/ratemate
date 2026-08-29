import { z } from 'zod';
import type { Room } from '@api/db/schema/index.js';
import { hotelScopeParametersSchema } from '@api/routes/scope.js';
import { paginationQuerySchema } from '@api/utils/index.js';

// Adds the room id to the hotel segment these routes are always mounted under.
// The hotel part is validated here and resolved by the subtree's scope hook,
// which runs after validation and before the handler.
//
// A collection route uses hotelScopeParametersSchema directly: there is no room
// id to add, and an alias for it would be a second name for one thing.
export const roomParametersSchema = hotelScopeParametersSchema.extend({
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
