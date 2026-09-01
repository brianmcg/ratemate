import { type AnyPgColumn, index, pgTable, uuid, varchar } from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns.js';
import { users } from './users.js';

export const hotels = pgTable(
  'hotels',
  {
    id: id(),
    // Nullable for now — made NOT NULL UNIQUE once the backfill migration runs.
    // See migration 0011/0012.
    ownerId: uuid('owner_id').references((): AnyPgColumn => users.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 256 }).notNull(),
    ...timestamps,
  },
  // The keyset sort order for the operator's listing.
  (table) => [index('hotels_created_id').on(table.createdAt, table.id)],
);

export type Hotel = typeof hotels.$inferSelect;
