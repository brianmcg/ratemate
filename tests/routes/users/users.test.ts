/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { AppInstance } from '@api/app.js';
import { createHotel, loginAs, loginAsAdmin, resetState, startTestApp } from '@tests/helpers.js';
import type { AdminUserListResponse } from '@tests/types.js';

describe('account listing', () => {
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

  const tenant = async (email: string, name: string) => {
    const auth = await loginAs(app, email);
    await createHotel(app, auth, name);

    return auth;
  };

  test('lists accounts without ever exposing a password hash', async () => {
    await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/users?includeTotal=true',
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 200);
    assert.ok(!response.payload.includes('passwordHash'));
    assert.ok(!response.payload.includes('password_hash'));
    assert.ok(!response.payload.includes('$argon2'));

    const body = response.json<AdminUserListResponse>();
    assert.equal(body.total, 2);
    assert.deepEqual(body.items.map((user) => user.role).toSorted(), ['admin', 'user']);
  });

  test('the account listing paginates', async () => {
    await tenant('first@example.com', 'Seaview');
    await tenant('second@example.com', 'Hillside');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/users?limit=1&includeTotal=true',
      headers: { cookie: admin.cookie },
    });
    const body = response.json<AdminUserListResponse>();

    assert.equal(body.items.length, 1);
    assert.equal(body.total, 3);
  });

  test('an ordinary account cannot list accounts', async () => {
    const owner = await tenant('first@example.com', 'Seaview');

    const response = await app.inject({
      url: '/v1/users?includeTotal=true',
      headers: { cookie: owner.cookie },
    });

    assert.equal(response.statusCode, 403);
  });
});
