import { type SQL, sql } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { type Cursor, type CursorCollection, encodeCursor } from './pagination.js';

export type Page<T> = {
  items: T[];
  // eslint-disable-next-line @typescript-eslint/no-restricted-types -- the wire carries JSON null on the last page, not an absent field
  nextCursor: string | null;
  hasMore: boolean;
  total?: number;
};

// A row-value comparison, satisfied from a composite index in one descent. It
// compares values, so a cursor whose row was deleted still resolves.
export const afterCursor = (
  createdAt: PgColumn,
  id: PgColumn,
  cursor: Cursor | undefined,
): SQL | undefined =>
  cursor === undefined
    ? undefined
    : sql`(${createdAt}, ${id}) > (${cursor.createdAt.toISOString()}, ${cursor.id})`;

// Asks for one row more than the page; its arrival is what `hasMore` reports.
export const toPage = <T extends { id: string; createdAt: Date }>(
  collection: CursorCollection,
  rows: T[],
  limit: number,
): Page<T> => {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items.at(-1);

  return {
    items,
    hasMore,
    nextCursor:
      hasMore && last ? encodeCursor(collection, { createdAt: last.createdAt, id: last.id }) : null,
  };
};

// The count is awaited beside the rows, so ?includeTotal=true costs no extra
// round trip. An absent count means the caller did not ask, not a total of zero.
export const collectPage = async <T extends { id: string; createdAt: Date }>(
  collection: CursorCollection,
  rowsQuery: PromiseLike<T[]>,
  totalQuery: PromiseLike<Array<{ value: number }>> | undefined,
  limit: number,
): Promise<Page<T>> => {
  const [rows, totals] = await Promise.all([rowsQuery, totalQuery]);
  const page = toPage(collection, rows, limit);

  return totals === undefined ? page : { ...page, total: totals[0]?.value ?? 0 };
};

export const mapPage = <T, U>(page: Page<T>, toResponse: (row: T) => U): Page<U> => ({
  ...page,
  items: page.items.map((row) => toResponse(row)),
});
