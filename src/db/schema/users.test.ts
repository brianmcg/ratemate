/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { eq } from 'drizzle-orm';
import type { AppInstance } from '@api/app.js';
import { hotels, users } from '@api/db/schema/index.js';
import { resetState, startTestApp } from '@api/test/helpers.js';

// The columns carry guarantees no route can express. They are asserted here,
// against the database, rather than trusted from the schema file.
// Drizzle's own message carries the query, not the constraint. The name is on
// the PostgresError it wraps under `cause`.
const violates = (constraint: string) => (error: unknown) =>
  (error as { cause?: { constraint_name?: string } }).cause?.constraint_name === constraint;

describe('users schema', () => {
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

  const insertUser = async (values: Record<string, unknown>) => {
    const [user] = await app.db
      .insert(users)
      .values({ email: 'a@example.com', passwordHash: 'hash', ...values })
      .returning();

    return user;
  };

  const insertHotel = async (name: string) => {
    const [hotel] = await app.db.insert(hotels).values({ name }).returning();
    assert.ok(hotel);
    return hotel;
  };

  test('a new user is a plain user, not an admin', async () => {
    const user = await insertUser({});

    assert.equal(user?.role, 'user');
  });

  test('a role outside the allowed set is rejected by the database', async () => {
    await assert.rejects(
      async () => insertUser({ role: 'superuser' }),
      violates('users_role_valid'),
    );
  });

  test('a user may exist with no hotel', async () => {
    const user = await insertUser({});

    assert.equal(user?.hotelId, null);
  });

  // No unique index on hotel_id. One account per hotel is enforced in the
  // registration path, so lifting it later is a code change, not a migration.
  test('two accounts may point at the same hotel', async () => {
    const hotel = await insertHotel('Seaview');

    await insertUser({ email: 'first@example.com', hotelId: hotel.id });
    const second = await insertUser({ email: 'second@example.com', hotelId: hotel.id });

    assert.equal(second?.hotelId, hotel.id);
  });

  // ON DELETE SET NULL, so deleting a hotel returns its owner to zero rather
  // than deleting the account with it.
  test('deleting a hotel frees its owner instead of deleting them', async () => {
    const hotel = await insertHotel('Seaview');
    const owner = await insertUser({ hotelId: hotel.id });
    assert.ok(owner);

    await app.db.delete(hotels).where(eq(hotels.id, hotel.id));

    const [after_] = await app.db.select().from(users).where(eq(users.id, owner.id));

    assert.ok(after_, 'the account MUST survive its hotel');
    assert.equal(after_.hotelId, null);
  });
});
