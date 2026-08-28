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
  // Unique on the lowercased address, so casing variants cannot both register.
  // A lookup by email MUST compare on lower(email) to use this index.
  (table) => [uniqueIndex('users_email_lower_unique').on(sql`lower(${table.email})`)],
);
