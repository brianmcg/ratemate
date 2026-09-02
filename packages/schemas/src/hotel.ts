import { type Static, Type } from 'typebox';

// The shape both a hotel's owner and the operator read — and, since the admin
// UI lists and edits hotels directly, the shape apps/web renders too.
export const hotelResponseSchema = Type.Object(
  {
    id: Type.String({ format: 'uuid' }),
    ownerId: Type.String({ format: 'uuid' }),
    name: Type.String(),
    createdAt: Type.String({ format: 'date-time' }),
    updatedAt: Type.String({ format: 'date-time' }),
  },
  { description: 'A hotel, in the one shape both its owner and the operator read.' },
);

export type Hotel = Static<typeof hotelResponseSchema>;

// What both the owner's and the operator's forms send. Carries no id: a hotel
// is addressed by the path. `ownerId` is read only for a caller with
// MANAGE_ANY_HOTEL — see apps/api's hotels.routes.ts.
export const hotelBodySchema = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 256, pattern: String.raw`\S` }),
    ownerId: Type.Optional(Type.String({ format: 'uuid' })),
  },
  { additionalProperties: false },
);

export type HotelBody = Static<typeof hotelBodySchema>;
