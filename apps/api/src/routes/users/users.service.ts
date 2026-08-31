import { asc, count } from 'drizzle-orm';
import type { AccountSummary } from './users.schema.js';
import type { Database } from '@api/db/index.js';
import { users } from '@api/db/schema/index.js';
import {
  afterCursor,
  collectPage,
  decodeCursor,
  type Page,
  type PaginationQuery,
} from '@api/utils/index.js';

// Selected field by field, never `select()`, so a column added later cannot reach
// this response by being forgotten.
export const findAllUsers = async (
  database: Database,
  { limit, cursor, includeTotal }: PaginationQuery,
): Promise<Page<AccountSummary>> => {
  const seek = afterCursor(users.createdAt, users.id, decodeCursor('users', cursor));

  const rowsQuery = database
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
      hotelId: users.hotelId,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
    })
    .from(users)
    .where(seek)
    .orderBy(asc(users.createdAt), asc(users.id))
    .limit(limit + 1);

  const totalQuery = includeTotal ? database.select({ value: count() }).from(users) : undefined;

  return collectPage('users', rowsQuery, totalQuery, limit);
};
