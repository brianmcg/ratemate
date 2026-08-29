import { timestamp, uuid } from 'drizzle-orm/pg-core';

export const id = () => uuid('id').primaryKey().defaultRandom();

// Millisecond precision, not postgres' default microseconds. A JS Date cannot
// represent more, so a value read out and sent back -- which is exactly what a
// pagination cursor does -- would be truncated downward and then compare as
// EARLIER than the row it came from. That returns the same row on the next
// page. Storing what the application can represent removes the class of bug.
export const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, precision: 3 })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};
