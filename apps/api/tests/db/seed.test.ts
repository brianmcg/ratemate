/* oxlint-disable typescript/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { eq, sql } from 'drizzle-orm';
import { seedAdmin } from '@api/db/seed.js';
import type { AppInstance } from '@api/app.js';
import { hotels, users } from '@api/db/schema/index.js';
import { resetState, startTestApp } from '@tests/helpers.js';
import { verifyPassword } from '@api/utils/index.js';

describe('admin seed', () => {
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

  const findAdmin = async (email: string) => {
    const [user] = await app.db
      .select()
      .from(users)
      .where(eq(sql`lower(${users.email})`, email.toLowerCase()));

    return user;
  };

  test('creates an admin with no hotel', async () => {
    await seedAdmin(app.db, 'owner@example.com', 'a password');

    const admin = await findAdmin('owner@example.com');
    const owned = await app.db
      .select()
      .from(hotels)
      .where(eq(hotels.ownerId, admin?.id ?? ''));

    assert.equal(admin?.role, 'admin');
    assert.equal(owned.length, 0);
    assert.equal(admin?.name, 'Admin');
  });

  test('stores the password hashed, never in the clear', async () => {
    await seedAdmin(app.db, 'owner@example.com', 'a password');

    const admin = await findAdmin('owner@example.com');

    assert.notEqual(admin?.passwordHash, 'a password');
    assert.equal(await verifyPassword(admin?.passwordHash ?? '', 'a password'), true);
  });

  // Setup scripts get run twice. The second run MUST be inert.
  test('a second run creates no second admin', async () => {
    await seedAdmin(app.db, 'owner@example.com', 'a password');
    await seedAdmin(app.db, 'owner@example.com', 'a password');

    const admins = await app.db.select().from(users);

    assert.equal(admins.length, 1);
  });

  // Re-running setup MUST NOT quietly revert a password the operator changed.
  test('a second run leaves an existing password alone', async () => {
    await seedAdmin(app.db, 'owner@example.com', 'the original');
    const before_ = await findAdmin('owner@example.com');

    await seedAdmin(app.db, 'owner@example.com', 'a different password');
    const after_ = await findAdmin('owner@example.com');

    assert.equal(after_?.passwordHash, before_?.passwordHash);
  });

  // Casing MUST NOT create a second account: the unique index is on lower(email).
  test('a second run under different casing is still the same admin', async () => {
    await seedAdmin(app.db, 'Owner@Example.com', 'a password');
    await seedAdmin(app.db, 'owner@example.com', 'a password');

    const admins = await app.db.select().from(users);

    assert.equal(admins.length, 1);
  });

  // Silently doing nothing would look like success while leaving no admin.
  test('refuses when the address is already held by a non-admin', async () => {
    await app.db
      .insert(users)
      .values({ email: 'owner@example.com', name: 'Owner', passwordHash: 'x', role: 'user' });

    await assert.rejects(
      async () => seedAdmin(app.db, 'owner@example.com', 'a password'),
      /not an admin/iv,
    );
  });
});
