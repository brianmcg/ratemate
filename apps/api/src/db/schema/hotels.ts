import { type AnyPgColumn, index, pgTable, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns.js';
import { users } from './users.js';

export const hotels = pgTable(
  'hotels',
  {
    id: id(),
    // Every hotel has exactly one owner, by construction — a hotel is never
    // created without one. UNIQUE is the other half: one hotel per owner.
    ownerId: uuid('owner_id')
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 256 }).notNull(),
    ...timestamps,
  },
  (table) => [
    // The keyset sort order for the operator's listing.
    index('hotels_created_id').on(table.createdAt, table.id),
    uniqueIndex('hotels_owner_id_unique').on(table.ownerId),
  ],
);

export type Hotel = typeof hotels.$inferSelect;
