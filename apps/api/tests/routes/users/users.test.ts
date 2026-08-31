/* oxlint-disable typescript/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { AppInstance } from '@api/app.js';
import { createHotel, loginAs, loginAsAdmin, resetState, startTestApp } from '@tests/helpers.js';
import type { AccountListResponse, ErrorResponse } from '@tests/types.js';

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

    const body = response.json<AccountListResponse>();
    assert.equal(body.total, 2);
    assert.deepEqual(body.items.map((user) => user.role).toSorted(), ['admin', 'user']);
  });

  test("includes each account's name", async () => {
    await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/users',
      headers: { cookie: admin.cookie },
    });

    const body = response.json<AccountListResponse>();
    assert.deepEqual(body.items.map((account) => account.name).toSorted(), ['Admin', 'Owner']);
  });

  test('the account listing paginates', async () => {
    await tenant('first@example.com', 'Seaview');
    await tenant('second@example.com', 'Hillside');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/users?limit=1&includeTotal=true',
      headers: { cookie: admin.cookie },
    });
    const body = response.json<AccountListResponse>();

    assert.equal(body.items.length, 1);
    assert.equal(body.total, 3);
  });

  test('pages the account listing with a cursor, seeing each account once', async () => {
    await tenant('first@example.com', 'Seaview');
    await tenant('second@example.com', 'Hillside');
    const admin = await loginAsAdmin(app);

    const seen: string[] = [];
    // oxlint-disable-next-line typescript/no-restricted-types -- the wire carries JSON null on the last page
    let cursor: string | null = '';

    for (let page = 0; page < 5 && cursor !== null; page++) {
      const query: string = cursor === '' ? '' : `&cursor=${encodeURIComponent(cursor)}`;
      // oxlint-disable-next-line no-await-in-loop -- paging is sequential by definition
      const response = await app.inject({
        url: `/v1/users?limit=2${query}`,
        headers: { cookie: admin.cookie },
      });
      const body = response.json<AccountListResponse>();
      seen.push(...body.items.map((account) => account.email));
      cursor = body.nextCursor;
    }

    assert.equal(seen.length, 3, 'two tenants and the operator, each exactly once');
    assert.equal(new Set(seen).size, 3, 'no duplicate across pages');
    assert.equal(cursor, null, 'the walk MUST terminate');
  });

  test('a malformed cursor is refused', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/users?cursor=nonsense',
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 400);
    assert.equal(response.json<ErrorResponse>().code, 'ERR_INVALID_CURSOR');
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
