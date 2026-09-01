import { type Static, Type } from 'typebox';
import { roleSchema } from './roles.js';

// Never the password hash. The admin UI's account list and edit form render
// this directly, alongside apps/api's own /v1/users responses.
export const accountSchema = Type.Object(
  {
    id: Type.String({ format: 'uuid' }),
    email: Type.String(),
    name: Type.String(),
    role: roleSchema,
    hotelId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
    createdAt: Type.String({ format: 'date-time' }),
    updatedAt: Type.String({ format: 'date-time' }),
  },
  { description: 'An account. The password hash is never on the wire.' },
);

export type Account = Static<typeof accountSchema>;
