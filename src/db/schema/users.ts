import { sql } from 'drizzle-orm';
import { pgTable, uniqueIndex, varchar } from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns.js';

export const users = pgTable(
  'users',
  {
    id: id(),
    email: varchar('email', { length: 256 }).notNull(),
    ...timestamps,
  },
  // Uniqueness is enforced on the lowercased address, so Foo@example.com and
  // foo@example.com cannot both be registered. This is a functional index
  // rather than a plain unique constraint on the column so the database holds
  // the invariant no matter which code path does the writing -- but it means
  // lookups must also compare on lower(email) to be case-insensitive and use
  // this index.
  (table) => [uniqueIndex('users_email_lower_unique').on(sql`lower(${table.email})`)],
);
