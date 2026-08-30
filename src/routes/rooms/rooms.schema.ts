import { type Static, Type } from 'typebox';
import type { Room } from '@api/db/schema/index.js';
import { hotelScopeParametersSchema } from '@api/routes/scope.js';
import { pageResponseSchema } from '@api/utils/index.js';

// Spread rather than composed, so the result is one flat schema rather than an
// allOf that a reader and a documentation generator both have to unpick.
export const roomParametersSchema = Type.Object({
  ...hotelScopeParametersSchema.properties,
  roomId: Type.String({ format: 'uuid' }),
});

// Both columns are 32-bit integers. Without the bound, Postgres raises on
// overflow and a value the schema could have refused becomes a 500.
const INT4_MAX = 2_147_483_647;

// No hotel id: the hotel comes from the path, where it is authorized, so a body
// naming one is refused rather than ignored.
export const roomBodySchema = Type.Object(
  {
    number: Type.Integer({ exclusiveMinimum: 0, maximum: INT4_MAX }),
    beds: Type.Integer({ exclusiveMinimum: 0, maximum: INT4_MAX }),
  },
  { additionalProperties: false },
);

// Standard JSON Schema, so the "at least one field" rule reaches the generated
// documentation instead of living only in code.
export const roomUpdateBodySchema = Type.Partial(roomBodySchema, {
  minProperties: 1,
  additionalProperties: false,
});

// The hotel id is reported, not accepted. It is always the caller's own.
export const roomResponseSchema = Type.Object(
  {
    id: Type.String({ format: 'uuid' }),
    hotelId: Type.String({ format: 'uuid' }),
    number: Type.Integer(),
    beds: Type.Integer(),
    createdAt: Type.String({ format: 'date-time' }),
    updatedAt: Type.String({ format: 'date-time' }),
  },
  { description: 'A room. `number` is unique within its hotel, not across hotels.' },
);

// A bare array cannot say whether more rows exist.
export const roomListResponseSchema = pageResponseSchema(roomResponseSchema);

export type RoomBody = Static<typeof roomBodySchema>;
export type RoomUpdateBody = Static<typeof roomUpdateBodySchema>;

// The annotated return type is load-bearing: serialization coerces rather than
// checks, so a null would be written as 0 or "" instead of failing.
export const toRoomResponse = (room: Room): Static<typeof roomResponseSchema> => ({
  ...room,
  createdAt: room.createdAt.toISOString(),
  updatedAt: room.updatedAt.toISOString(),
});
