/* oxlint-disable typescript/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { eq } from 'drizzle-orm';
import type { AppInstance } from '@api/app.js';
import { hotels, users } from '@api/db/schema/index.js';
import { resetState, startTestApp } from '@tests/helpers.js';

// Drizzle's own message carries the query, not the constraint. The name is on
// the PostgresError it wraps under `cause`.
const violates = (constraint: string) => (error: unknown) =>
  (error as { cause?: { constraint_name?: string } }).cause?.constraint_name === constraint;

describe('hotels schema', () => {
  let app: AppInstance;

  before(async () => {
    app = await startTestApp();
  });

  beforeEach(async () => {
    await resetState(app);
  });

  after(async () => {
    await app.close();
  });

  const insertUser = async (email: string) => {
    const [user] = await app.db
      .insert(users)
      .values({ email, name: 'A', passwordHash: 'hash' })
      .returning();
    assert.ok(user);

    return user;
  };

  // NOT NULL is enforced by the type Drizzle's own insert accepts, not runtime
  // rejection — `ownerId` cannot be omitted without a cast, so there is nothing
  // to exercise here beyond what TypeScript already refuses to compile.
  test('an owner naming nobody is rejected', async () => {
    await assert.rejects(
      async () =>
        app.db
          .insert(hotels)
          .values({ name: 'Seaview', ownerId: '00000000-0000-4000-8000-000000000000' }),
      violates('hotels_owner_id_users_id_fk'),
    );
  });

  // UNIQUE, not just NOT NULL: an owner's second hotel is refused by the
  // database, not by application code.
  test('an owner may have at most one hotel', async () => {
    const owner = await insertUser('a@example.com');
    await app.db.insert(hotels).values({ name: 'Seaview', ownerId: owner.id });

    await assert.rejects(
      async () => app.db.insert(hotels).values({ name: 'Hillside', ownerId: owner.id }),
      violates('hotels_owner_id_unique'),
    );
  });

  // ON DELETE CASCADE: the hotel is the owner's, not a shared resource, so it
  // does not outlive the account.
  test('deleting the owner deletes their hotel', async () => {
    const owner = await insertUser('a@example.com');
    const [hotel] = await app.db
      .insert(hotels)
      .values({ name: 'Seaview', ownerId: owner.id })
      .returning();
    assert.ok(hotel);

    await app.db.delete(users).where(eq(users.id, owner.id));

    const remaining = await app.db.select().from(hotels).where(eq(hotels.id, hotel.id));
    assert.equal(remaining.length, 0);
  });
});
