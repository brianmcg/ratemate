import { type Static, Type } from 'typebox';
import type { Room } from '@api/db/schema/index.js';
import { hotelScopeParametersSchema } from '@api/routes/scope.js';
import { pageResponseSchema } from '@api/utils/index.js';

// Adds the room id to the hotel segment these routes are always mounted under.
// The hotel part is validated here and resolved by the subtree's scope hook,
// which runs after validation and before the handler.
//
// Spread rather than composed, so the result is one flat schema rather than an
// allOf that a reader and a documentation generator both have to unpick.
//
// A collection route uses hotelScopeParametersSchema directly: there is no room
// id to add, and an alias for it would be a second name for one thing.
export const roomParametersSchema = Type.Object({
  ...hotelScopeParametersSchema.properties,
  roomId: Type.String({ format: 'uuid' }),
});

// Both columns are 32-bit integers. Without the bound Postgres raises on
// overflow, and a value the schema could have refused becomes a 500.
const INT4_MAX = 2_147_483_647;

// No hotel id, and no additional properties: the hotel comes from the session,
// so a body naming one is a request the API refuses to interpret rather than
// one it ignores.
export const roomBodySchema = Type.Object(
  {
    number: Type.Integer({ exclusiveMinimum: 0, maximum: INT4_MAX }),
    beds: Type.Integer({ exclusiveMinimum: 0, maximum: INT4_MAX }),
  },
  { additionalProperties: false },
);

// Standard JSON Schema, so the "at least one field" rule survives into the
// generated documentation instead of living only in code.
export const roomUpdateBodySchema = Type.Partial(roomBodySchema, {
  minProperties: 1,
  additionalProperties: false,
});

// The hotel id is reported, not accepted. It is always the caller's own.
export const roomResponseSchema = Type.Object({
  id: Type.String({ format: 'uuid' }),
  hotelId: Type.String({ format: 'uuid' }),
  number: Type.Integer(),
  beds: Type.Integer(),
  createdAt: Type.String({ format: 'date-time' }),
  updatedAt: Type.String({ format: 'date-time' }),
});

// A bare array cannot say whether more rows exist.
export const roomListResponseSchema = pageResponseSchema(roomResponseSchema);

export type RoomBody = Static<typeof roomBodySchema>;
export type RoomUpdateBody = Static<typeof roomUpdateBodySchema>;

// Shared with the admin surface, alongside the schema it satisfies.
//
// The return type is the schema's own. Serialization coerces rather than
// checks, so a null would be written as 0 or an empty string. This annotation
// is what refuses one.
export const toRoomResponse = (room: Room): Static<typeof roomResponseSchema> => ({
  ...room,
  createdAt: room.createdAt.toISOString(),
  updatedAt: room.updatedAt.toISOString(),
});
