import { z } from 'zod';

// Never the password hash. Stated here so the shape an operator sees is
// declared in one place.
export const accountSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  role: z.string(),
  hotelId: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const accountListResponseSchema = z.object({
  items: z.array(accountSchema),
  total: z.number().int().nonnegative(),
});

export type AccountSummary = {
  id: string;
  email: string;
  role: string;
  // eslint-disable-next-line @typescript-eslint/no-restricted-types -- drizzle returns null for a nullable column
  hotelId: string | null;
  createdAt: Date;
  updatedAt: Date;
};
