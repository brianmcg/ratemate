import { type Static, Type } from 'typebox';
import { roleSchema } from './roles.js';

// Its own shape, not the stored row plus a field: apps/api's `authenticate`
// loads only what authorisation needs, and fabricating the rest would put
// invented data on the wire.
export const sessionResponseSchema = Type.Object(
  {
    id: Type.String({ format: 'uuid' }),
    email: Type.String(),
    name: Type.String(),
    role: roleSchema,
    hotelId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
    csrfToken: Type.String(),
  },
  {
    description:
      'The session. Every mutating request MUST echo `csrfToken` in `X-CSRF-Token`. The cookie is set separately and is not readable by script.',
  },
);

export type Session = Static<typeof sessionResponseSchema>;
