/* oxlint-disable typescript/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { eq } from 'drizzle-orm';
import type { AppInstance } from '@api/app.js';
import { hotels } from '@api/db/schema/index.js';
import {
  authHeaders,
  createHotel,
  jsonHeaders,
  loginAs,
  loginAsAdmin,
  postHotel,
  resetState,
  startTestApp,
} from '@tests/helpers.js';
import type {
  AccountListResponse,
  AccountResponse,
  ErrorResponse,
  HotelResponse,
  SessionResponse,
} from '@tests/types.js';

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

describe('account CRUD', () => {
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

  const validBody = { email: 'new@example.com', name: 'New Person', password: 'a good password' };

  const createAccount = async (admin: { cookie: string; csrfToken: string }, body: object) =>
    app.inject({
      method: 'POST',
      url: '/v1/users',
      headers: jsonHeaders(admin),
      payload: body,
    });

  test('creates an account', async () => {
    const admin = await loginAsAdmin(app);

    const response = await createAccount(admin, { ...validBody, role: 'user' });

    assert.equal(response.statusCode, 201);
    const body = response.json<AccountResponse>();
    assert.equal(body.email, 'new@example.com');
    assert.equal(body.role, 'user');
    assert.equal(body.hotelId, null);
    assert.ok(!response.payload.includes('passwordHash'));
  });

  // The one HTTP path to the admin role, other than pnpm run db:seed.
  test('creates an admin account', async () => {
    const admin = await loginAsAdmin(app);

    const response = await createAccount(admin, { ...validBody, role: 'admin' });

    assert.equal(response.statusCode, 201);
    assert.equal(response.json<AccountResponse>().role, 'admin');
  });

  // Success criterion 3 of 0013-admin-foundation: an admin-created account is
  // a real account, indistinguishable from a self-registered one.
  test('an admin-created user can log in, and the admin can then create a hotel for them', async () => {
    const admin = await loginAsAdmin(app);
    const created = await createAccount(admin, { ...validBody, role: 'user' });
    const { id } = created.json<AccountResponse>();

    const login = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: { email: validBody.email, password: validBody.password },
    });
    assert.equal(login.statusCode, 200);
    assert.equal(login.json<SessionResponse>().id, id);

    const hotel = await postHotel(app, admin, { name: 'Seaview', ownerId: id });
    assert.equal(hotel.statusCode, 201);
    assert.equal(hotel.json<HotelResponse>().owner.id, id);
  });

  test('a non-admin cannot create an account', async () => {
    const owner = await loginAs(app, 'first@example.com');

    const response = await createAccount(owner, { ...validBody, role: 'user' });

    assert.equal(response.statusCode, 403);
  });

  test('a duplicate email is refused', async () => {
    const admin = await loginAsAdmin(app);
    await createAccount(admin, { ...validBody, role: 'user' });

    const response = await createAccount(admin, { ...validBody, role: 'user' });

    assert.equal(response.statusCode, 409);
  });

  test('an account creation needs a session and a csrf token', async () => {
    const admin = await loginAsAdmin(app);

    const anonymous = await app.inject({
      method: 'POST',
      url: '/v1/users',
      headers: { 'content-type': 'application/json' },
      payload: { ...validBody, role: 'user' },
    });
    const noToken = await app.inject({
      method: 'POST',
      url: '/v1/users',
      headers: { cookie: admin.cookie, 'content-type': 'application/json' },
      payload: { ...validBody, role: 'user' },
    });

    assert.equal(anonymous.statusCode, 401);
    assert.equal(noToken.statusCode, 403);
  });

  test('reads an account by id', async () => {
    const admin = await loginAsAdmin(app);
    const created = await createAccount(admin, { ...validBody, role: 'user' });
    const { id } = created.json<AccountResponse>();

    const response = await app.inject({
      url: `/v1/users/${id}`,
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json<AccountResponse>().email, 'new@example.com');
  });

  test('reading a nonexistent account 404s', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/users/00000000-0000-4000-8000-000000000000',
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 404);
  });

  test('edits an account, including its role', async () => {
    const admin = await loginAsAdmin(app);
    const created = await createAccount(admin, { ...validBody, role: 'user' });
    const { id } = created.json<AccountResponse>();

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/users/${id}`,
      headers: jsonHeaders(admin),
      payload: { name: 'Renamed', role: 'admin' },
    });

    assert.equal(response.statusCode, 200);
    const body = response.json<AccountResponse>();
    assert.equal(body.name, 'Renamed');
    assert.equal(body.role, 'admin');
  });

  test('an empty edit is refused, not treated as a no-op', async () => {
    const admin = await loginAsAdmin(app);
    const created = await createAccount(admin, { ...validBody, role: 'user' });
    const { id } = created.json<AccountResponse>();

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/users/${id}`,
      headers: jsonHeaders(admin),
      payload: {},
    });

    assert.equal(response.statusCode, 400);
  });

  test('editing a nonexistent account 404s', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'PATCH',
      url: '/v1/users/00000000-0000-4000-8000-000000000000',
      headers: jsonHeaders(admin),
      payload: { name: 'Nobody' },
    });

    assert.equal(response.statusCode, 404);
  });

  test('a new password logs in and the old one no longer does', async () => {
    const admin = await loginAsAdmin(app);
    const created = await createAccount(admin, { ...validBody, role: 'user' });
    const { id } = created.json<AccountResponse>();

    await app.inject({
      method: 'PATCH',
      url: `/v1/users/${id}`,
      headers: jsonHeaders(admin),
      payload: { password: 'a different password' },
    });

    const oldPassword = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: { email: validBody.email, password: validBody.password },
    });
    const newPassword = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: { email: validBody.email, password: 'a different password' },
    });

    assert.equal(oldPassword.statusCode, 401);
    assert.equal(newPassword.statusCode, 200);
  });

  test('deletes an account', async () => {
    const admin = await loginAsAdmin(app);
    const created = await createAccount(admin, { ...validBody, role: 'user' });
    const { id } = created.json<AccountResponse>();

    const response = await app.inject({
      method: 'DELETE',
      url: `/v1/users/${id}`,
      headers: authHeaders(admin),
    });
    const gone = await app.inject({ url: `/v1/users/${id}`, headers: { cookie: admin.cookie } });

    assert.equal(response.statusCode, 204);
    assert.equal(gone.statusCode, 404);
  });

  // ON DELETE CASCADE: the hotel is the owner's, not a shared resource.
  test('deleting an account cascades to the hotel it owned', async () => {
    const admin = await loginAsAdmin(app);
    const owner = await loginAs(app, 'first@example.com');
    const hotel = await createHotel(app, owner, 'Seaview');

    await app.inject({
      method: 'DELETE',
      url: `/v1/users/${owner.userId}`,
      headers: authHeaders(admin),
    });

    const remaining = await app.db.select().from(hotels).where(eq(hotels.id, hotel.id));
    assert.equal(remaining.length, 0);
  });

  test('deleting a nonexistent account 404s', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'DELETE',
      url: '/v1/users/00000000-0000-4000-8000-000000000000',
      headers: authHeaders(admin),
    });

    assert.equal(response.statusCode, 404);
  });

  // No self-account guard, by design: an admin can edit or delete their own
  // account like any other.
  test('an admin can delete their own account', async () => {
    const admin = await loginAsAdmin(app);
    const me = await app.inject({ url: '/v1/auth/me', headers: { cookie: admin.cookie } });
    const { id } = me.json<AccountResponse>();

    const response = await app.inject({
      method: 'DELETE',
      url: `/v1/users/${id}`,
      headers: authHeaders(admin),
    });

    assert.equal(response.statusCode, 204);
  });

  test('a non-admin cannot read, edit or delete any account', async () => {
    const owner = await loginAs(app, 'first@example.com');
    const admin = await loginAsAdmin(app);
    const me = await app.inject({ url: '/v1/auth/me', headers: { cookie: admin.cookie } });
    const { id } = me.json<AccountResponse>();

    const read = await app.inject({ url: `/v1/users/${id}`, headers: { cookie: owner.cookie } });
    const edit = await app.inject({
      method: 'PATCH',
      url: `/v1/users/${id}`,
      headers: jsonHeaders(owner),
      payload: { name: 'Nope' },
    });
    const remove = await app.inject({
      method: 'DELETE',
      url: `/v1/users/${id}`,
      headers: authHeaders(owner),
    });

    assert.equal(read.statusCode, 403);
    assert.equal(edit.statusCode, 403);
    assert.equal(remove.statusCode, 403);
  });
});
