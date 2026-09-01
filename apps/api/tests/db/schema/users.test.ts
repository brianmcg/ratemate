/* oxlint-disable typescript/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { AppInstance } from '@api/app.js';
import { users } from '@api/db/schema/index.js';
import { resetState, startTestApp } from '@tests/helpers.js';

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
      .values({ email: 'a@example.com', name: 'A', passwordHash: 'hash', ...values })
      .returning();

    return user;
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
});
