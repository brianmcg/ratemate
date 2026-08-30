import { Buffer } from 'node:buffer';
import { type Static, type TSchema, Type } from 'typebox';
import { Value } from 'typebox/value';
import { InvalidCursor } from './errors.js';

// `created_at` alone can tie, so the id is what makes the ordering total.
export type Cursor = {
  createdAt: Date;
  id: string;
};

// Naming the collection is what makes a cursor from one list rejected by
// another, rather than decoding cleanly into a page from the wrong place.
const cursorPayloadSchema = Type.Object(
  {
    c: Type.Enum(['hotels', 'rooms', 'users']),
    t: Type.String({ format: 'date-time' }),
    i: Type.String({ format: 'uuid' }),
  },
  // A cursor this API issued carries these three keys and no others, so a
  // fourth means the value was built rather than returned.
  { additionalProperties: false },
);

// Derived, so a new collection is added in one place.
export type CursorCollection = Static<typeof cursorPayloadSchema>['c'];

// Opaque on purpose: a client that decoded this would couple itself to the sort key.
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
    // Throws on a bad shape, and on a malformed uuid or timestamp: TypeBox checks
    // `format`, so a forged cursor cannot reach the query and fail there as a 500.
    Value.Assert(cursorPayloadSchema, json);
    payload = json;
  } catch {
    throw new InvalidCursor();
  }

  // A cursor from another list decodes cleanly; only this refuses it.
  if (payload.c !== collection) {
    throw new InvalidCursor();
  }

  return { createdAt: new Date(payload.t), id: payload.i };
};

// Strict, so an unexpected parameter is a 400 rather than one quietly dropped.
// That depends on buildApp setting removeAdditional to false.
export const paginationQuerySchema = Type.Object(
  {
    limit: Type.Integer({ minimum: 1, maximum: 100, default: 50 }),
    cursor: Type.Optional(Type.String()),
    // The COUNT is paid only where a screen displays one.
    includeTotal: Type.Boolean({ default: false }),
  },
  { additionalProperties: false },
);

export type PaginationQuery = Static<typeof paginationQuerySchema>;

export const pageResponseSchema = <T extends TSchema>(item: T) =>
  Type.Object(
    {
      items: Type.Array(item),
      nextCursor: Type.Union([Type.String(), Type.Null()]),
      hasMore: Type.Boolean(),
      total: Type.Optional(Type.Integer({ minimum: 0 })),
    },
    {
      description:
        'One page, oldest first. `nextCursor` is null on the last page, and MUST be sent back unread: its contents are not part of the API.',
    },
  );
