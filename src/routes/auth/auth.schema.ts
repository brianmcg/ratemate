import { type Static, Type } from 'typebox';

// Strict, so a caller cannot smuggle a role or a hotel into a new account.
export const registerBodySchema = Type.Object(
  {
    email: Type.String({ format: 'email', maxLength: 256 }),
    // Length is the whole policy. Composition rules push people towards
    // predictable substitutions without adding entropy.
    password: Type.String({ minLength: 8, maxLength: 200 }),
  },
  { additionalProperties: false },
);

// Deliberately looser than registration: no format and no minimum length, so an
// existing account MUST NOT be locked out by a policy that tightened after it
// was created.
export const loginBodySchema = Type.Object(
  {
    email: Type.String({ maxLength: 256 }),
    password: Type.String({ maxLength: 200 }),
  },
  { additionalProperties: false },
);

// One shape for every response that starts or reports a session, so a client
// gets the csrf token it needs from whichever it called.
//
// Its own shape, not the stored row plus a field: authenticate loads only what
// authorisation needs, and inventing timestamps to satisfy a shared schema
// would put fabricated data on the wire.
export const sessionResponseSchema = Type.Object({
  id: Type.String({ format: 'uuid' }),
  email: Type.String(),
  role: Type.String(),
  hotelId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
  csrfToken: Type.String(),
});

export type RegisterBody = Static<typeof registerBodySchema>;
export type LoginBody = Static<typeof loginBodySchema>;
