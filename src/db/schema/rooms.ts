import { integer, pgTable, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns.js';
import { hotels } from './hotels.js';

export const rooms = pgTable(
  'rooms',
  {
    id: id(),
    hotelId: uuid('hotel_id')
      .notNull()
      // Restricted, not cascaded: deleting a hotel MUST NOT silently take its
      // rooms with it. The service answers 409.
      .references(() => hotels.id, { onDelete: 'restrict' }),
    number: integer('number').notNull(),
    beds: integer('beds').notNull(),
    ...timestamps,
  },
  // Held in the database, not checked before inserting: a check-then-insert
  // races another request between the two statements. Scoped to the hotel, so
  // two hotels MAY both have a room 101.
  (table) => [uniqueIndex('rooms_hotel_number_unique').on(table.hotelId, table.number)],
);

export type Room = typeof rooms.$inferSelect;
