import { z } from 'zod';

// One definition for every list endpoint. Strict, so an unexpected parameter is
// a 400 rather than one quietly dropped -- which is what stops a caller
// smuggling a scope, such as ?hotelId=, past a route that no longer reads one.
export const paginationQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict();

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
