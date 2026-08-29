import { asc, count } from 'drizzle-orm';
import type { AccountSummary } from './users.schema.js';
import type { Database } from '@api/db/index.js';
import { users } from '@api/db/schema/index.js';
import type { PaginationQuery } from '@api/utils/index.js';

// Selected field by field, never `select()`. A column added to users later
// cannot reach this response by being forgotten -- the password hash least of
// all.
export const findAllUsers = async (
  database: Database,
  { limit, offset }: PaginationQuery,
): Promise<{ items: AccountSummary[]; total: number }> => {
  const [items, totals] = await Promise.all([
    database
      .select({
        id: users.id,
        email: users.email,
        role: users.role,
        hotelId: users.hotelId,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .orderBy(asc(users.createdAt), asc(users.id))
      .limit(limit)
      .offset(offset),
    database.select({ value: count() }).from(users),
  ]);

  return { items, total: totals[0]?.value ?? 0 };
};
