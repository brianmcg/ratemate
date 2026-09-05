import { sql, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { PAGE_SIZE_DEFAULT } from 'schemas';
import { CursorStale, InvalidCursor } from './errors.js';

// The seek position: the sort key of the last row a page carried. Every
// collection is ordered by `(created_at, id)` — `created_at` alone can tie, and
// `id` is what makes the ordering total and the seek correct. A row carries
// more than this; only this is encoded.
export type Cursor = { createdAt: Date; id: string };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iv;

// The filters a page was read under, in one stable string. Sorted by key, so
// two requests asking the same thing produce the same value however the query
// was ordered.
//
// JSON, not `key=value` pairs joined on `&`: that spelling is not injective,
// because a value may contain the separators. `{ name: 'a&b=c' }` and
// `{ name: 'a', b: 'c' }` both flatten to `name=a&b=c`, so a cursor minted
// under one would be accepted under the other — the confidently wrong list
// this string exists to refuse. Each collection offers a single filter today,
// which is the only reason that collision is out of reach; the second one
// would put it back.
const canonicalFilters = (filters: Record<string, string | boolean | undefined>): string =>
  JSON.stringify(
    Object.entries(filters)
      .filter(([, value]) => value !== undefined)
      .toSorted(([left], [right]) => (left < right ? -1 : 1)),
  );

// Opaque, so the sort key can change without breaking a client that only ever
// echoes what `links.next` gave it. Timestamps are `precision: 3`, so an
// instant survives this round trip exactly — see db/schema/columns.ts. The
// filters travel with it so a cursor cannot be replayed under different ones.
const encodeCursor = ({ createdAt, id }: Cursor, filters: string): string =>
  Buffer.from(JSON.stringify({ t: createdAt.toISOString(), i: id, f: filters })).toString(
    'base64url',
  );

// Client input, so nothing here may reach a query unchecked: a value that is
// not this API's own cursor is a 400, never a guess at what was meant.
const decodeCursor = (value: string, filters: string): Cursor => {
  let parsed: unknown;

  try {
    parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  } catch {
    throw new InvalidCursor();
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new InvalidCursor();
  }

  const { t, i, f } = parsed as { t?: unknown; i?: unknown; f?: unknown };

  if (typeof t !== 'string' || typeof i !== 'string' || !UUID_PATTERN.test(i)) {
    throw new InvalidCursor();
  }

  const createdAt = new Date(t);

  if (Number.isNaN(createdAt.getTime())) {
    throw new InvalidCursor();
  }

  // Last, because the two codes mean different things to a client: stale says
  // the token is this API's own and the filters moved under it, so restarting
  // the paging is the fix. A token that is not well-formed is not stale, and
  // MUST NOT be reported as though restarting would help.
  //
  // A cursor is a position in one filtered ordering. Seeking with it into
  // another would answer a confidently wrong list rather than an error, which
  // is the failure spec 0017 named and this refuses.
  if (f !== filters) {
    throw new CursorStale();
  }

  return { createdAt, id: i };
};

// The seek itself, written once for every collection that pages. A row-value
// comparison, which Postgres satisfies from the composite `(created_at, id)`
// index in one descent — not the OR-of-ANDs a hand-expanded version would be.
// Newest first, so it runs backwards through that same index.
//
// The casts are load-bearing: the values arrive as bound parameters, which
// Postgres will not compare against a row value without being told their types.
export const seekBefore = (createdAt: PgColumn, id: PgColumn, cursor: Cursor): SQL =>
  sql`(${createdAt}, ${id}) < (${cursor.createdAt.toISOString()}::timestamptz, ${cursor.id}::uuid)`;

// A page is read one row longer than it answers with, so whether another page
// exists costs no second statement. The extra row is dropped here, and the
// last row kept is what the next cursor points at.
const takePage = <T extends Cursor>(
  rows: T[],
  size: number,
  filters: string,
): { rows: T[]; next: string | null } => {
  const hasMore = rows.length > size;
  const page = hasMore ? rows.slice(0, size) : rows;
  const last = page.at(-1);

  return { rows: page, next: hasMore && last ? encodeCursor(last, filters) : null };
};

// `self` is the request as it arrived; `next` is that same request with the
// cursor moved on. A client follows the link rather than assembling a query,
// which is what lets the cursor stay opaque.
const collectionLinks = (url: string, next: string | null) => {
  // The base is never used: only the path and query are read back out.
  const parsed = new URL(url, 'http://links.invalid');
  const self = `${parsed.pathname}${parsed.search}`;

  if (next === null) {
    return { self, next: null };
  }

  parsed.searchParams.set('page[cursor]', next);

  return { self, next: `${parsed.pathname}${parsed.search}` };
};

// The whole paging protocol for one request, so a route states what it filters
// by and nothing else. The canonical filter string is computed once here and
// used by both halves: the cursor a request arrives with is decoded against it,
// and the cursor `links.next` mints carries it. Threaded by hand, those two
// could disagree — and every `next` would then mint a cursor its own next
// request refuses.
export const paginate = (
  query: { 'page[size]'?: number; 'page[cursor]'?: string },
  filters: Record<string, string | boolean | undefined>,
) => {
  const size = query['page[size]'] ?? PAGE_SIZE_DEFAULT;
  const canonical = canonicalFilters(filters);
  const cursor = query['page[cursor]'];

  return {
    // What the service asks the database for. One row longer than the answer.
    seek: {
      limit: size + 1,
      ...(cursor !== undefined && { after: decodeCursor(cursor, canonical) }),
    },
    // What its rows become: the page, and the links that carry the same filters
    // forward.
    page: <T extends Cursor>(rows: T[], url: string) => {
      const { rows: page, next } = takePage(rows, size, canonical);

      return { rows: page, links: collectionLinks(url, next) };
    },
  };
};
