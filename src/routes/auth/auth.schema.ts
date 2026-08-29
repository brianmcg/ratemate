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

export type RegisterBody = z.infer<typeof registerBodySchema>;
