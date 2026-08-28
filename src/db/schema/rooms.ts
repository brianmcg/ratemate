import { integer, pgTable, uniqueIndex } from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns.js';

export const rooms = pgTable(
  'rooms',
  {
    id: id(),
    number: integer('number').notNull(),
    beds: integer('beds').notNull(),
    ...timestamps,
  },
  // Held in the database, not checked before inserting: a check-then-insert
  // races another request between the two statements.
  (table) => [uniqueIndex('rooms_number_unique').on(table.number)],
);

export type Room = typeof rooms.$inferSelect;
