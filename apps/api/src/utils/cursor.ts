import { CursorStale, InvalidCursor } from './errors.js';

// The seek position: the sort key of the last row a page carried. Every
// collection is ordered by `(created_at, id)` — `created_at` alone can tie, and
// `id` is what makes the ordering total and the seek correct.
export type Cursor = { createdAt: Date; id: string };

// A row carries more than the sort key; only the key is encoded.
type SortKey = { createdAt: Date; id: string };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iv;

// The filters a page was read under, in one stable string. Sorted by key, so
// two requests asking the same thing produce the same value however the query
// was ordered.
export const canonicalFilters = (filters: Record<string, string | undefined>): string =>
  Object.entries(filters)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${String(value)}`)
    .toSorted()
    .join('&');

// Opaque, so the sort key can change without breaking a client that only ever
// echoes what `links.next` gave it. Timestamps are `precision: 3`, so an
// instant survives this round trip exactly — see db/schema/columns.ts. The
// filters travel with it so a cursor cannot be replayed under different ones.
export const encodeCursor = ({ createdAt, id }: SortKey, filters: string): string =>
  Buffer.from(JSON.stringify({ t: createdAt.toISOString(), i: id, f: filters })).toString(
    'base64url',
  );

// Client input, so nothing here may reach a query unchecked: a value that is
// not this API's own cursor is a 400, never a guess at what was meant.
export const decodeCursor = (value: string, filters: string): Cursor => {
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

  // A cursor is a position in one filtered ordering. Seeking with it into
  // another would answer a confidently wrong list rather than an error, which
  // is the failure spec 0017 named and this refuses.
  if (f !== filters) {
    throw new CursorStale();
  }

  const createdAt = new Date(t);

  if (Number.isNaN(createdAt.getTime())) {
    throw new InvalidCursor();
  }

  return { createdAt, id: i };
};

// A page is read one row longer than it answers with, so whether another page
// exists costs no second statement. The extra row is dropped here, and the
// last row kept is what the next cursor points at.
export const takePage = <T extends SortKey>(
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
export const collectionLinks = (url: string, next: string | null) => {
  // The base is never used: only the path and query are read back out.
  const parsed = new URL(url, 'http://links.invalid');
  const self = `${parsed.pathname}${parsed.search}`;

  if (next === null) {
    return { self, next: null };
  }

  parsed.searchParams.set('page[cursor]', next);

  return { self, next: `${parsed.pathname}${parsed.search}` };
};
