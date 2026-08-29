import { index, pgTable, varchar } from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns.js';

export const hotels = pgTable(
  'hotels',
  {
    id: id(),
    name: varchar('name', { length: 256 }).notNull(),
    ...timestamps,
  },
  // The keyset sort order for the operator's listing.
  (table) => [index('hotels_created_id').on(table.createdAt, table.id)],
);

export type Hotel = typeof hotels.$inferSelect;
