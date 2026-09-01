import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  check,
  index,
  pgTable,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns.js';
import { hotels } from './hotels.js';

export const users = pgTable(
  'users',
  {
    id: id(),
    email: varchar('email', { length: 256 }).notNull(),
    name: varchar('name', { length: 256 }).notNull(),
    passwordHash: varchar('password_hash', { length: 256 }).notNull(),
    role: varchar('role', { length: 20 }).notNull().default('user'),
    // Nullable, and deliberately not unique: one account per hotel is enforced at
    // registration, so lifting that is a code change rather than a migration.
    hotelId: uuid('hotel_id').references((): AnyPgColumn => hotels.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    // Unique on the lowercased address, so a lookup by email MUST compare on
    // lower(email) to be case-insensitive and use this index.
    uniqueIndex('users_email_lower_unique').on(sql`lower(${table.email})`),
    // A varchar with a check, not a pg enum: a new role is an edited constraint.
    check('users_role_valid', sql`${table.role} in ('admin', 'user')`),
    // The keyset sort order for the operator's account listing.
    index('users_created_id').on(table.createdAt, table.id),
  ],
);

export type User = typeof users.$inferSelect;
