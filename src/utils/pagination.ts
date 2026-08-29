import { Buffer } from 'node:buffer';
import { z } from 'zod';
import { InvalidCursor } from './errors.js';

// A position in the (created_at, id) ordering. `created_at` alone can tie, so
// the id is what makes the ordering total and the seek correct.
export type Cursor = {
  createdAt: Date;
  id: string;
};

// The collections that paginate. Naming it in the cursor is what makes a
// cursor from one list rejected by another rather than silently returning a
// plausible page, and it is where a version would go if the sort key changed.
export type CursorCollection = 'hotels' | 'rooms' | 'users';

const cursorPayloadSchema = z.object({
  c: z.enum(['hotels', 'rooms', 'users']),
  t: z.iso.datetime(),
  i: z.uuid(),
});

// Opaque on purpose. A client that decodes this would couple itself to the sort
// key, and the encoding is what leaves that free to change.
export const encodeCursor = (collection: CursorCollection, { createdAt, id }: Cursor): string => {
  const payload = JSON.stringify({ c: collection, t: createdAt.toISOString(), i: id });

  return Buffer.from(payload).toString('base64url');
};

// Client input, so a malformed one is a 400 and MUST NOT reach a query.
export const decodeCursor = (
  collection: CursorCollection,
  cursor: string | undefined,
): Cursor | undefined => {
  if (cursor === undefined) {
    return undefined;
  }

  let payload;

  try {
    const json: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    payload = cursorPayloadSchema.parse(json);
  } catch {
    throw new InvalidCursor();
  }

  // A cursor from another list decodes cleanly -- it is only a timestamp and a
  // uuid -- and would return a plausible page from the wrong collection.
  if (payload.c !== collection) {
    throw new InvalidCursor();
  }

  return { createdAt: new Date(payload.t), id: payload.i };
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
