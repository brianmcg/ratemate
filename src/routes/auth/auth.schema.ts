import { z } from 'zod';

// Strict, so a caller cannot smuggle a role or a hotel into a new account.
export const registerBodySchema = z
  .object({
    email: z.email().max(256),
    // Length is the whole policy. Composition rules push people towards
    // predictable substitutions without adding entropy.
    password: z.string().min(8).max(200),
  })
  .strict();

// The stored row minus its hash, which MUST NOT cross the wire.
export const userResponseSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  role: z.string(),
  hotelId: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

// Deliberately looser than registration: an existing account MUST NOT be locked
// out by a policy that tightened after it was created.
export const loginBodySchema = z
  .object({
    email: z.string().max(256),
    password: z.string().max(200),
  })
  .strict();

// One shape for every response that starts or reports a session, so a client
// gets the csrf token it needs from whichever it called.
//
// Its own shape, not the stored row plus a field: authenticate loads only what
// authorisation needs, and inventing timestamps to satisfy a shared schema
// would put fabricated data on the wire.
export const sessionResponseSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  role: z.string(),
  hotelId: z.uuid().nullable(),
  csrfToken: z.string(),
});

export type RegisterBody = z.infer<typeof registerBodySchema>;
export type LoginBody = z.infer<typeof loginBodySchema>;
