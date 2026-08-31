import { type Static, Type } from 'typebox';
import { roleSchema } from '@api/utils/index.js';

// Strict, so a caller cannot smuggle a role or a hotel into a new account.
export const registerBodySchema = Type.Object(
  {
    email: Type.String({ format: 'email', maxLength: 256 }),
    // Length is the whole policy: composition rules buy predictable substitutions
    // rather than entropy.
    password: Type.String({ minLength: 8, maxLength: 200 }),
  },
  { additionalProperties: false },
);

// Looser than registration on purpose: an existing account MUST NOT be locked
// out by a policy that tightens later.
export const loginBodySchema = Type.Object(
  {
    email: Type.String({ maxLength: 256 }),
    password: Type.String({ maxLength: 200 }),
  },
  { additionalProperties: false },
);

// Its own shape, not the stored row plus a field: authenticate loads only what
// authorisation needs, and fabricating the rest would put invented data on the wire.
export const sessionResponseSchema = Type.Object(
  {
    id: Type.String({ format: 'uuid' }),
    email: Type.String(),
    role: roleSchema,
    hotelId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
    csrfToken: Type.String(),
  },
  {
    description:
      'The session. Every mutating request MUST echo `csrfToken` in `X-CSRF-Token`. The cookie is set separately and is not readable by script.',
  },
);

export type RegisterBody = Static<typeof registerBodySchema>;
export type LoginBody = Static<typeof loginBodySchema>;
