import { type Static, Type } from 'typebox';
import { emailSchema, EMAIL_MAX_LENGTH } from './email.js';
import { nameSchema } from './name.js';
import { passwordSchema, PASSWORD_MAX_LENGTH } from './password.js';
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

// Strict, so a caller cannot smuggle a role or a hotel into a new account.
export const registerBodySchema = Type.Object(
  {
    email: emailSchema,
    name: nameSchema,
    password: passwordSchema,
  },
  { additionalProperties: false },
);

// Looser than registration on purpose: an existing account MUST NOT be locked
// out by a policy that tightens later. Deliberately not `emailSchema`/
// `passwordSchema` — only the max length is shared, since a login MUST NOT
// refuse a credential that register would have accepted.
export const loginBodySchema = Type.Object(
  {
    email: Type.String({ maxLength: EMAIL_MAX_LENGTH }),
    password: Type.String({ maxLength: PASSWORD_MAX_LENGTH }),
  },
  { additionalProperties: false },
);

export type RegisterBody = Static<typeof registerBodySchema>;
export type LoginBody = Static<typeof loginBodySchema>;
