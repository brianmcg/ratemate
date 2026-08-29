import { Buffer } from 'node:buffer';
import { z } from 'zod';
import { InvalidCursor } from './errors.js';

// A position in the (created_at, id) ordering. `created_at` alone can tie, so
// the id is what makes the ordering total and the seek correct.
export type Cursor = {
  createdAt: Date;
  id: string;
};

const cursorPayloadSchema = z.object({ t: z.iso.datetime(), i: z.uuid() });

// Opaque on purpose. A client that decodes this would couple itself to the sort
// key, and the encoding is what leaves that free to change.
export const encodeCursor = ({ createdAt, id }: Cursor): string =>
  Buffer.from(JSON.stringify({ t: createdAt.toISOString(), i: id })).toString('base64url');

// Client input, so a malformed one is a 400 and MUST NOT reach a query.
export const decodeCursor = (cursor: string | undefined): Cursor | undefined => {
  if (cursor === undefined) {
    return undefined;
  }

  try {
    const json: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    const payload = cursorPayloadSchema.parse(json);

    return { createdAt: new Date(payload.t), id: payload.i };
  } catch {
    throw new InvalidCursor();
  }
};

// One definition for every list endpoint. Strict, so an unexpected parameter is
// a 400 rather than one quietly dropped -- `offset` included, now that it is
// gone.
export const paginationQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().optional(),
    // The COUNT is paid only where a screen displays one.
    includeTotal: z.stringbool().default(false),
  })
  .strict();

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

// What every list endpoint returns. `hasMore` is free: the query asks for one
// row more than the page and reports whether it arrived.
export const pageResponseSchema = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    nextCursor: z.string().nullable(),
    hasMore: z.boolean(),
    total: z.number().int().nonnegative().optional(),
  });
