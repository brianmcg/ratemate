import { pgTable, varchar } from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns';

export const users = pgTable('users', {
  id: id(),
  email: varchar('email', { length: 256 }).notNull(),
  ...timestamps,
});
