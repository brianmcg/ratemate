import { and, asc, type SQL, sql } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { type Cursor, encodeCursor } from './pagination.js';

export type Page<T> = {
  items: T[];
  // eslint-disable-next-line @typescript-eslint/no-restricted-types -- the wire carries JSON null on the last page, not an absent field
  nextCursor: string | null;
  hasMore: boolean;
  total?: number;
};

// The seek predicate: a row-value comparison Postgres satisfies from a
// composite index in one descent, rather than counting past rows.
//
// It compares values, not a reference to a row, so a cursor whose row has since
// been deleted still resolves to the right position.
export const afterCursor = (
  createdAt: PgColumn,
  id: PgColumn,
  cursor: Cursor | undefined,
): SQL | undefined =>
  cursor === undefined
    ? undefined
    : sql`(${createdAt}, ${id}) > (${cursor.createdAt.toISOString()}, ${cursor.id})`;

export const orderByKeyset = (createdAt: PgColumn, id: PgColumn) => [asc(createdAt), asc(id)];

// Asks for one row more than the page. Its arrival is what `hasMore` reports,
// which costs nothing beyond the row itself.
export const toPage = <T extends { id: string; createdAt: Date }>(
  rows: T[],
  limit: number,
): Page<T> => {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items.at(-1);

  return {
    items,
    hasMore,
    nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
  };
};

export const scopedWhere = (...parts: Array<SQL | undefined>): SQL | undefined =>
  and(...parts.filter((part): part is SQL => part !== undefined));

// Maps a page's rows to their wire form, leaving the pagination fields alone.
export const mapPage = <T, U>(page: Page<T>, toResponse: (row: T) => U): Page<U> => ({
  ...page,
  items: page.items.map((row) => toResponse(row)),
});
