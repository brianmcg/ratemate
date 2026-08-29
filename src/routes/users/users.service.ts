import { count } from 'drizzle-orm';
import type { AccountSummary } from './users.schema.js';
import type { Database } from '@api/db/index.js';
import { users } from '@api/db/schema/index.js';
import {
  afterCursor,
  decodeCursor,
  orderByKeyset,
  type Page,
  type PaginationQuery,
  scopedWhere,
  toPage,
} from '@api/utils/index.js';

// Selected field by field, never `select()`. A column added to users later
// cannot reach this response by being forgotten -- the password hash least of
// all.
export const findAllUsers = async (
  database: Database,
  { limit, cursor, includeTotal }: PaginationQuery,
): Promise<Page<AccountSummary>> => {
  const seek = afterCursor(users.createdAt, users.id, decodeCursor(cursor));

  const rowsPromise = database
    .select({
      id: users.id,
      email: users.email,
      role: users.role,
      hotelId: users.hotelId,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
    })
    .from(users)
    .where(scopedWhere(seek))
    .orderBy(...orderByKeyset(users.createdAt, users.id))
    .limit(limit + 1);

  const totalPromise = includeTotal ? database.select({ value: count() }).from(users) : undefined;

  const [rows, totals] = await Promise.all([rowsPromise, totalPromise]);
  const page = toPage(rows, limit);

  return totals === undefined ? page : { ...page, total: totals[0]?.value ?? 0 };
};
