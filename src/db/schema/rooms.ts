import { integer, pgTable } from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns.js';

export const rooms = pgTable('rooms', {
  id: id(),
  number: integer('number').notNull(),
  beds: integer('beds').notNull(),
  ...timestamps,
});

export type Room = typeof rooms.$inferSelect;
