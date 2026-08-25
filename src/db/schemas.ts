import { integer, pgTable, serial, timestamp, varchar } from 'drizzle-orm/pg-core';

export const timestamps = {
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  email: varchar('email', { length: 256 }).notNull(),
  ...timestamps,
});

export const rooms = pgTable('rooms', {
  id: serial('id').primaryKey(),
  number: integer('number').notNull(),
  beds: integer('beds').notNull(),
  ...timestamps,
});
