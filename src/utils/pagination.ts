import { Buffer } from 'node:buffer';
import { type Static, type TSchema, Type } from 'typebox';
import { Value } from 'typebox/value';
import { InvalidCursor } from './errors.js';

// A position in the (created_at, id) ordering. `created_at` alone can tie, so
// the id is what makes the ordering total and the seek correct.
export type Cursor = {
  createdAt: Date;
  id: string;
};

// The collections that paginate. Naming one in the cursor is what makes a
// cursor from one list rejected by another rather than silently returning a
// plausible page, and it is where a version would go if the sort key changed.
const cursorPayloadSchema = Type.Object(
  {
    c: Type.Enum(['hotels', 'rooms', 'users']),
    t: Type.String({ format: 'date-time' }),
    i: Type.String({ format: 'uuid' }),
  },
  // Strict, like every other schema here that reads client input. A cursor this
  // API issued carries these three keys and no others, so a fourth means the
  // value was built rather than returned.
  //
  // A version belongs in `c`, which is already where a changed sort key would
  // be named. Adding a key instead would make a newer replica's cursor a 400 on
  // an older one mid-deploy: paging restarts, rather than an older replica
  // reading a cursor it only half understands.
  { additionalProperties: false },
);

// Derived, so a new collection is added in one place. Two declarations of one
// list can disagree, and nothing would fail when they did.
export type CursorCollection = Static<typeof cursorPayloadSchema>['c'];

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
    // Throws on a bad shape, and on a malformed uuid or timestamp: TypeBox
    // checks `format` by default, so a forged cursor cannot reach the query and
    // fail there as a 500.
    Value.Assert(cursorPayloadSchema, json);
    payload = json;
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

// One definition for every list endpoint. additionalProperties is false, so an
// unexpected parameter is a 400 rather than one quietly dropped -- `offset`
// included, now that it is gone. That depends on buildApp setting ajv's
// removeAdditional to false; its default strips instead.
//
// Nothing coerces here: ajv's coerceTypes turns the query string's `50` into a
// number and `true` into a boolean before this schema sees either.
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

// What every list endpoint returns. `hasMore` is free: the query asks for one
// row more than the page and reports whether it arrived.
export const pageResponseSchema = <T extends TSchema>(item: T) =>
  Type.Object({
    items: Type.Array(item),
    nextCursor: Type.Union([Type.String(), Type.Null()]),
    hasMore: Type.Boolean(),
    total: Type.Optional(Type.Integer({ minimum: 0 })),
  });
