import { index, integer, pgTable, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns.js';
import { hotels } from './hotels.js';

export const rooms = pgTable(
  'rooms',
  {
    id: id(),
    hotelId: uuid('hotel_id')
      .notNull()
      // Cascaded: a hotel is owned by one account, and deleting it is that
      // owner closing their own property. One irreversible statement.
      .references(() => hotels.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    beds: integer('beds').notNull(),
    ...timestamps,
  },
  // Held in the database, not checked before inserting: a check-then-insert
  // races another request between the two statements. Scoped to the hotel, so
  // two hotels MAY both have a room 101.
  (table) => [
    uniqueIndex('rooms_hotel_number_unique').on(table.hotelId, table.number),
    // The keyset sort order. Without this the cursor seek scans.
    index('rooms_hotel_created_id').on(table.hotelId, table.createdAt, table.id),
  ],
);

export type Room = typeof rooms.$inferSelect;
