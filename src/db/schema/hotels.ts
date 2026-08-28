import { pgTable, varchar } from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns.js';

export const hotels = pgTable('hotels', {
  id: id(),
  name: varchar('name', { length: 256 }).notNull(),
  ...timestamps,
});

export type Hotel = typeof hotels.$inferSelect;
