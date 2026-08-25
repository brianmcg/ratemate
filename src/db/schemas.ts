import { integer, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';

const id = () => uuid('id').primaryKey().defaultRandom();

export const timestamps = {
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const users = pgTable('users', {
  id: id(),
  email: varchar('email', { length: 256 }).notNull(),
  ...timestamps,
});

export const rooms = pgTable('rooms', {
  id: id(),
  number: integer('number').notNull(),
  beds: integer('beds').notNull(),
  ...timestamps,
});
