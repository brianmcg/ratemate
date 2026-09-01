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
