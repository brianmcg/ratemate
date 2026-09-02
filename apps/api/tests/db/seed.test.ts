/* oxlint-disable typescript/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { inspect } from 'node:util';
import { eq, sql } from 'drizzle-orm';
import { seedConfig, seedUser } from '@api/db/seed.js';
import type { AppInstance } from '@api/app.js';
import { hotels, users } from '@api/db/schema/index.js';
import { resetState, startTestApp } from '@tests/helpers.js';
import { verifyPassword } from '@api/utils/index.js';

// Driven with an explicit source rather than the parsed environment, so the
// production case is reachable without a production process. Only production
// can reach the refusal at all: every other environment defaults all three.
describe('seed configuration', () => {
  const complete = {
    USER_EMAIL: 'real@corp.com',
    USER_PASSWORD: 'a real password',
    USER_ROLE: 'admin',
  } as const;

  test('takes the account it is given', () => {
    assert.deepEqual(seedConfig(complete), {
      email: 'real@corp.com',
      password: 'a real password',
      role: 'admin',
    });
  });

  // Refusing here is what stops production seeding a half-configured account.
  // Each case omits one variable, which is how an unset one actually arrives.
  test('refuses when any one of the three is unset', () => {
    const refusal = /MUST all be set/v;

    assert.throws(() => seedConfig({ USER_PASSWORD: 'p', USER_ROLE: 'admin' }), refusal);
    assert.throws(() => seedConfig({ USER_EMAIL: 'a@b.com', USER_ROLE: 'admin' }), refusal);
    assert.throws(() => seedConfig({ USER_EMAIL: 'a@b.com', USER_PASSWORD: 'p' }), refusal);
  });

  // `USER_EMAIL=` in a .env file, or a deployment secret that resolved to
  // nothing, arrives set but empty. Seeding an account with no address then
  // reports success while leaving nobody able to log in.
  test('refuses a blank value as firmly as a missing one', () => {
    const refusal = /MUST all be set/v;

    assert.throws(() => seedConfig({ ...complete, USER_EMAIL: '' }), refusal);
    assert.throws(() => seedConfig({ ...complete, USER_PASSWORD: '   ' }), refusal);
  });

  // This script writes users.email without passing a route, so it MUST restate
  // the rule those routes carry rather than storing what they would refuse.
  test('refuses an address the API would refuse from anyone else', () => {
    const refusal = /USER_EMAIL MUST be an email address/v;

    assert.throws(() => seedConfig({ ...complete, USER_EMAIL: 'not-an-email' }), refusal);
    assert.throws(() => seedConfig({ ...complete, USER_EMAIL: 'two@@at.com' }), refusal);
    assert.throws(
      () => seedConfig({ ...complete, USER_EMAIL: `${'x'.repeat(250)}@corp.com` }),
      refusal,
      'over 256 characters MUST NOT reach the varchar and fail as a driver error',
    );
  });

  // Padding produced an account nobody could log into: login compares
  // lower(email) and trims nothing, so the address never matches what is typed.
  test('refuses a padded address rather than storing it unusable', () => {
    assert.throws(
      () => seedConfig({ ...complete, USER_EMAIL: '  real@corp.com  ' }),
      /USER_EMAIL MUST be an email address/v,
    );
  });

  test('takes an address the routes would accept', () => {
    assert.equal(seedConfig({ ...complete, USER_EMAIL: 'a@b.co' }).email, 'a@b.co');
  });

  // Sharing a schema object is not the same as sharing a rule: while the rule
  // was `format: 'email'`, this script and the routes ran it through different
  // validators and answered differently for a@b, a@localhost and a@[127.0.0.1].
  // Only a comparison against the real route can catch that returning.
  test('answers exactly as POST /v1/auth/register does', async () => {
    const app = await startTestApp();
    const corpus = [
      'a@b',
      'a@b.c',
      'a@localhost',
      'a@b-.com',
      'a@[127.0.0.1]',
      'not-an-email',
      '  ada@example.com  ',
      'user+tag@corp.com',
      'user.name@corp.co.uk',
      'a@b..com',
      '.a@b.com',
      'manager@hotel.co.uk',
    ];

    try {
      for (const email of corpus) {
        await resetState(app);

        const response = await app.inject({
          method: 'POST',
          url: '/v1/auth/register',
          headers: { 'content-type': 'application/json' },
          payload: { email, name: 'Probe', password: 'password123' },
        });

        let seedAccepts = true;
        try {
          seedConfig({ ...complete, USER_EMAIL: email });
        } catch {
          seedAccepts = false;
        }

        assert.equal(
          response.statusCode !== 400,
          seedAccepts,
          `${email}: the register route and db:seed MUST answer alike`,
        );
      }
    } finally {
      await app.close();
    }
  });

  // The message reaches a shell history and a CI log alike.
  test('names the variables without printing a password', () => {
    const password = 'a-password-that-must-never-be-logged';

    assert.throws(
      () => seedConfig({ USER_PASSWORD: password }),
      (error: Error) => !inspect(error, { depth: null }).includes(password),
    );
  });
});

describe('user seed', () => {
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

  const findUser = async (email: string) => {
    const [user] = await app.db
      .select()
      .from(users)
      .where(eq(sql`lower(${users.email})`, email.toLowerCase()));

    return user;
  };

  test('creates an admin with no hotel', async () => {
    await seedUser(app.db, 'owner@example.com', 'a password', 'admin');

    const admin = await findUser('owner@example.com');
    const owned = await app.db
      .select()
      .from(hotels)
      .where(eq(hotels.ownerId, admin?.id ?? ''));

    assert.equal(admin?.role, 'admin');
    assert.equal(owned.length, 0);
    assert.equal(admin?.name, 'Admin');
  });

  test('creates a plain user', async () => {
    await seedUser(app.db, 'owner@example.com', 'a password', 'user');

    const user = await findUser('owner@example.com');

    assert.equal(user?.role, 'user');
    assert.equal(user?.name, 'User');
  });

  test('stores the password hashed, never in the clear', async () => {
    await seedUser(app.db, 'owner@example.com', 'a password', 'admin');

    const admin = await findUser('owner@example.com');

    assert.notEqual(admin?.passwordHash, 'a password');
    assert.equal(await verifyPassword(admin?.passwordHash ?? '', 'a password'), true);
  });

  // Setup scripts get run twice. The second run MUST be inert.
  test('a second run creates no second user', async () => {
    await seedUser(app.db, 'owner@example.com', 'a password', 'admin');
    await seedUser(app.db, 'owner@example.com', 'a password', 'admin');

    const seeded = await app.db.select().from(users);

    assert.equal(seeded.length, 1);
  });

  // Re-running setup MUST NOT quietly revert a password the operator changed.
  test('a second run leaves an existing password alone', async () => {
    await seedUser(app.db, 'owner@example.com', 'the original', 'admin');
    const before_ = await findUser('owner@example.com');

    await seedUser(app.db, 'owner@example.com', 'a different password', 'admin');
    const after_ = await findUser('owner@example.com');

    assert.equal(after_?.passwordHash, before_?.passwordHash);
  });

  // Casing MUST NOT create a second account: the unique index is on lower(email).
  test('a second run under different casing is still the same user', async () => {
    await seedUser(app.db, 'Owner@Example.com', 'a password', 'admin');
    await seedUser(app.db, 'owner@example.com', 'a password', 'admin');

    const seeded = await app.db.select().from(users);

    assert.equal(seeded.length, 1);
  });

  // Silently doing nothing would look like success while leaving no such user.
  test('refuses when the address is already held by a different role', async () => {
    await app.db
      .insert(users)
      .values({ email: 'owner@example.com', name: 'Owner', passwordHash: 'x', role: 'user' });

    await assert.rejects(
      async () => seedUser(app.db, 'owner@example.com', 'a password', 'admin'),
      /already exists as 'user', not 'admin'/iv,
    );
  });
});
