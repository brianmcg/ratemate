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
  // A room number identifies a room, so two rows cannot share one. Held in the
  // database rather than checked before inserting, for the same reason
  // users.email is: a check-then-insert races another request between the two
  // statements, and the constraint holds whatever code path does the writing.
  (table) => [uniqueIndex('rooms_number_unique').on(table.number)],
);

export type Room = typeof rooms.$inferSelect;
