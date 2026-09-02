import { type Static, Type } from 'typebox';
import { emailSchema } from './email.js';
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
    // `pattern` refuses an all-whitespace name, which is all a schema can do;
    // the service trims. Mirrors hotels.name's own non-blank rule.
    name: Type.String({ minLength: 1, maxLength: 256, pattern: String.raw`\S` }),
    // Length is the whole policy: composition rules buy predictable substitutions
    // rather than entropy.
    password: Type.String({ minLength: 8, maxLength: 200 }),
  },
  { additionalProperties: false },
);

// Looser than registration on purpose: an existing account MUST NOT be locked
// out by a policy that tightens later. Deliberately not `emailSchema`.
export const loginBodySchema = Type.Object(
  {
    email: Type.String({ maxLength: 256 }),
    password: Type.String({ maxLength: 200 }),
  },
  { additionalProperties: false },
);

export type RegisterBody = Static<typeof registerBodySchema>;
export type LoginBody = Static<typeof loginBodySchema>;
