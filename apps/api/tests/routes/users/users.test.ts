/* oxlint-disable typescript/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import type { AppInstance } from '@api/app.js';
import { hotels, users } from '@api/db/schema/index.js';
import {
  accountDocument,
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

    const response = await app.inject({ url: '/v1/users', headers: { cookie: admin.cookie } });

    assert.equal(response.statusCode, 200);
    assert.ok(!response.payload.includes('passwordHash'));
    assert.ok(!response.payload.includes('password_hash'));
    assert.ok(!response.payload.includes('$argon2'));

    const body = response.json<AccountListResponse>();
    assert.deepEqual(body.data.map((user) => user.attributes.role).toSorted(), ['admin', 'user']);
  });

  test("includes each account's name", async () => {
    await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/users',
      headers: { cookie: admin.cookie },
    });

    const body = response.json<AccountListResponse>();
    assert.deepEqual(body.data.map((account) => account.attributes.name).toSorted(), [
      'Admin',
      'Owner',
    ]);
  });

  test('lists accounts, and says when a page ends the collection', async () => {
    await tenant('first@example.com', 'Seaview');
    await tenant('second@example.com', 'Hillside');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({ url: '/v1/users', headers: { cookie: admin.cookie } });
    const body = response.json<AccountListResponse>();

    assert.equal(body.data.length, 3, 'two tenants and the operator');
    assert.equal(
      new Set(body.data.map((account) => account.attributes.email)).size,
      3,
      'each exactly once',
    );
    assert.equal(body.links.next, null);
    assert.deepEqual(Object.keys(body).toSorted(), ['data', 'links']);
  });

  // Rows written in one statement share `created_at` to the millisecond, so the
  // ordering among them falls to the id tiebreak — which is random. The column
  // is set rather than trusted to the clock.
  test('pages through every account exactly once, newest first', async () => {
    const admin = await loginAsAdmin(app);
    await app.db.insert(users).values(
      Array.from({ length: 7 }, (_, index) => ({
        email: `account${index}@example.com`,
        name: `Account ${index}`,
        passwordHash: 'not-a-real-hash',
        createdAt: new Date(Date.UTC(2026, 0, 1 + index)),
      })),
    );

    const seen: string[] = [];
    let url: string | null = '/v1/users?page%5Bsize%5D=3';

    while (url !== null) {
      // oxlint-disable-next-line no-await-in-loop -- each page names the next
      const page: LightMyRequestResponse = await app.inject({
        url,
        headers: { cookie: admin.cookie },
      });
      const body = page.json<AccountListResponse>();

      seen.push(...body.data.map((account) => account.attributes.name));
      url = body.links.next;
    }

    assert.equal(new Set(seen).size, seen.length, 'no row is served twice');
    // The operator's own account was created just now, so it sorts newest.
    assert.deepEqual(
      seen.filter((name) => name.startsWith('Account ')),
      ['Account 6', 'Account 5', 'Account 4', 'Account 3', 'Account 2', 'Account 1', 'Account 0'],
    );
  });

  test('a cursor this API did not issue is refused', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/users?page%5Bcursor%5D=not-a-cursor',
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 400);
    assert.equal(response.json<ErrorResponse>().errors[0]?.code, 'ERR_INVALID_CURSOR');
  });

  test('a page larger than the maximum is refused, not clamped', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/users?page%5Bsize%5D=101',
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 400);
  });

  // The schema is strict, so a paging parameter is refused rather than ignored.
  for (const query of ['limit=1', 'cursor=abc', 'offset=1', 'sort=name', 'page%5Bnumber%5D=2']) {
    test(`?${query} is refused, not quietly ignored`, async () => {
      const admin = await loginAsAdmin(app);

      const response = await app.inject({
        url: `/v1/users?${query}`,
        headers: { cookie: admin.cookie },
      });

      assert.equal(response.statusCode, 400);
    });
  }

  test('an ordinary account cannot list accounts', async () => {
    const owner = await tenant('first@example.com', 'Seaview');

    const response = await app.inject({ url: '/v1/users', headers: { cookie: owner.cookie } });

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

  const createAccount = async (
    admin: { cookie: string; csrfToken: string },
    body: Record<string, unknown>,
  ) =>
    app.inject({
      method: 'POST',
      url: '/v1/users',
      headers: jsonHeaders(admin),
      payload: accountDocument(body),
    });

  test('creates an account', async () => {
    const admin = await loginAsAdmin(app);

    const response = await createAccount(admin, { ...validBody, role: 'user' });

    assert.equal(response.statusCode, 201);
    const body = response.json<AccountResponse>().data;
    assert.equal(body.attributes.email, 'new@example.com');
    assert.equal(body.attributes.role, 'user');
    assert.ok(!response.payload.includes('passwordHash'));
    assert.ok(!response.payload.includes('hotelId'), 'the account response MUST NOT carry a hotel');
  });

  // The one HTTP path to the admin role, other than pnpm run db:seed.
  test('creates an admin account', async () => {
    const admin = await loginAsAdmin(app);

    const response = await createAccount(admin, { ...validBody, role: 'admin' });

    assert.equal(response.statusCode, 201);
    assert.equal(response.json<AccountResponse>().data.attributes.role, 'admin');
  });

  // Success criterion 3 of 0013-admin-foundation: an admin-created account is
  // a real account, indistinguishable from a self-registered one.
  test('an admin-created user can log in, and the admin can then create a hotel for them', async () => {
    const admin = await loginAsAdmin(app);
    const created = await createAccount(admin, { ...validBody, role: 'user' });
    const { id } = created.json<AccountResponse>().data;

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
    assert.equal(hotel.json<HotelResponse>().data.relationships.owner.data.id, id);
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
      payload: accountDocument({ ...validBody, role: 'user' }),
    });
    const noToken = await app.inject({
      method: 'POST',
      url: '/v1/users',
      headers: { cookie: admin.cookie, 'content-type': 'application/json' },
      payload: accountDocument({ ...validBody, role: 'user' }),
    });

    assert.equal(anonymous.statusCode, 401);
    assert.equal(noToken.statusCode, 403);
  });

  test('reads an account by id', async () => {
    const admin = await loginAsAdmin(app);
    const created = await createAccount(admin, { ...validBody, role: 'user' });
    const { id } = created.json<AccountResponse>().data;

    const response = await app.inject({
      url: `/v1/users/${id}`,
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json<AccountResponse>().data.attributes.email, 'new@example.com');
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
    const { id } = created.json<AccountResponse>().data;

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/users/${id}`,
      headers: jsonHeaders(admin),
      payload: accountDocument({ name: 'Renamed', role: 'admin' }, id),
    });

    assert.equal(response.statusCode, 200);
    const body = response.json<AccountResponse>().data;
    assert.equal(body.attributes.name, 'Renamed');
    assert.equal(body.attributes.role, 'admin');
  });

  test('an empty edit is refused, not treated as a no-op', async () => {
    const admin = await loginAsAdmin(app);
    const created = await createAccount(admin, { ...validBody, role: 'user' });
    const { id } = created.json<AccountResponse>().data;

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/users/${id}`,
      headers: jsonHeaders(admin),
      payload: accountDocument({}, id),
    });

    assert.equal(response.statusCode, 400);
  });

  test('editing a nonexistent account 404s', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'PATCH',
      url: '/v1/users/00000000-0000-4000-8000-000000000000',
      headers: jsonHeaders(admin),
      payload: accountDocument({ name: 'Nobody' }, '00000000-0000-4000-8000-000000000000'),
    });

    assert.equal(response.statusCode, 404);
  });

  test('a new password logs in and the old one no longer does', async () => {
    const admin = await loginAsAdmin(app);
    const created = await createAccount(admin, { ...validBody, role: 'user' });
    const { id } = created.json<AccountResponse>().data;

    await app.inject({
      method: 'PATCH',
      url: `/v1/users/${id}`,
      headers: jsonHeaders(admin),
      payload: accountDocument({ password: 'a different password' }, id),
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
    const { id } = created.json<AccountResponse>().data;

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
    const { id } = me.json<SessionResponse>();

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
    const { id } = me.json<SessionResponse>();

    const read = await app.inject({ url: `/v1/users/${id}`, headers: { cookie: owner.cookie } });
    const edit = await app.inject({
      method: 'PATCH',
      url: `/v1/users/${id}`,
      headers: jsonHeaders(owner),
      payload: accountDocument({ name: 'Nope' }, id),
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

describe('an account write document names what it addresses', () => {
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

  const body = {
    email: 'new@example.com',
    name: 'New Person',
    password: 'a good password',
    role: 'user',
  };

  test('a create names the account it made in Location', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'POST',
      url: '/v1/users',
      headers: jsonHeaders(admin),
      payload: accountDocument(body),
    });
    const { id } = response.json<AccountResponse>().data;

    assert.equal(response.statusCode, 201);
    assert.equal(response.headers.location, `/v1/users/${id}`);
  });

  test('a create for the wrong collection answers 409', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'POST',
      url: '/v1/users',
      headers: jsonHeaders(admin),
      payload: { data: { type: 'hotels', attributes: body } },
    });

    assert.equal(response.statusCode, 409);
    assert.equal(response.json<ErrorResponse>().errors[0]?.code, 'ERR_RESOURCE_TYPE_MISMATCH');
  });

  test('a create carrying its own id answers 403', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'POST',
      url: '/v1/users',
      headers: jsonHeaders(admin),
      payload: accountDocument(body, '00000000-0000-4000-8000-000000000001'),
    });

    assert.equal(response.statusCode, 403);
    assert.equal(response.json<ErrorResponse>().errors[0]?.code, 'ERR_CLIENT_ID_UNSUPPORTED');
  });

  test('an edit naming another account answers 409', async () => {
    const admin = await loginAsAdmin(app);
    const created = await app.inject({
      method: 'POST',
      url: '/v1/users',
      headers: jsonHeaders(admin),
      payload: accountDocument(body),
    });
    const { id } = created.json<AccountResponse>().data;

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/users/${id}`,
      headers: jsonHeaders(admin),
      payload: accountDocument({ name: 'Renamed' }, '00000000-0000-4000-8000-000000000001'),
    });

    assert.equal(response.statusCode, 409);
    assert.equal(response.json<ErrorResponse>().errors[0]?.code, 'ERR_RESOURCE_ID_MISMATCH');
  });
});

describe('filtering the account listing', () => {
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

  const seed = async (rows: { name: string; email: string; role?: string }[]) => {
    await app.db.insert(users).values(
      rows.map((row, index) => ({
        email: row.email,
        name: row.name,
        role: row.role ?? 'user',
        passwordHash: 'not-a-real-hash',
        createdAt: new Date(Date.UTC(2026, 0, 1 + index)),
      })),
    );
  };

  const names = async (admin: { cookie: string }, query: string) => {
    const response = await app.inject({
      url: `/v1/users?${query}`,
      headers: { cookie: admin.cookie },
    });

    return {
      status: response.statusCode,
      names: response
        .json<AccountListResponse>()
        .data.map((account) => account.attributes.name)
        .toSorted(),
    };
  };

  test('matches a name anywhere in it, ignoring case', async () => {
    const admin = await loginAsAdmin(app);
    await seed([
      { name: 'Adam', email: 'adam@example.com' },
      { name: 'Vlad', email: 'vlad@example.com' },
      { name: 'Someone', email: 'someone@example.com' },
    ]);

    assert.deepEqual((await names(admin, 'filter%5Bname%5D=AD')).names, ['Adam', 'Admin', 'Vlad']);
  });

  test('matches an email address the same way', async () => {
    const admin = await loginAsAdmin(app);
    await seed([
      { name: 'First', email: 'first@example.com' },
      { name: 'Second', email: 'second@elsewhere.com' },
    ]);

    assert.deepEqual((await names(admin, 'filter%5Bemail%5D=ELSEWHERE')).names, ['Second']);
  });

  // A wildcard typed into a filter is text, not syntax: `%` matches a per cent
  // sign, and a filter of `%` alone matches nothing rather than everything.
  test('treats a LIKE wildcard as the character it is', async () => {
    const admin = await loginAsAdmin(app);
    await seed([
      { name: '50% off', email: 'sale@example.com' },
      { name: 'Ordinary', email: 'ordinary@example.com' },
    ]);

    // Escaped, `%` matches the one name carrying a per cent sign. Unescaped it
    // would be a wildcard, and every row would come back.
    assert.deepEqual((await names(admin, 'filter%5Bname%5D=50%25')).names, ['50% off']);
    assert.deepEqual((await names(admin, 'filter%5Bname%5D=%25')).names, ['50% off']);
    assert.deepEqual((await names(admin, 'filter%5Bname%5D=_rdinary')).names, []);
  });

  test('takes a set of roles, and refuses anything that is not one', async () => {
    const admin = await loginAsAdmin(app);
    await seed([
      { name: 'An admin', email: 'a@example.com', role: 'admin' },
      { name: 'A user', email: 'u@example.com' },
    ]);

    const both = await names(admin, 'filter%5Brole%5D=admin,user');
    const admins = await names(admin, 'filter%5Brole%5D=admin');
    // Read directly: a refusal answers `errors`, so it has no rows to name.
    const nonsense = await app.inject({
      url: '/v1/users?filter%5Brole%5D=nonsense',
      headers: { cookie: admin.cookie },
    });

    assert.equal(both.names.length, 3, 'the two seeded and the operator');
    assert.deepEqual(admins.names, ['Admin', 'An admin']);
    assert.equal(nonsense.statusCode, 400);
  });

  test('an unknown filter is refused, not quietly ignored', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/users?filter%5Bnope%5D=x',
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 400);
  });

  test('filters and pages together, and every page keeps the filter', async () => {
    const admin = await loginAsAdmin(app);
    await seed(
      Array.from({ length: 5 }, (_, index) => ({
        name: `Match ${index}`,
        email: `match${index}@example.com`,
      })),
    );
    await seed([{ name: 'Other', email: 'other@example.com' }]);

    const first = await app.inject({
      url: '/v1/users?filter%5Bname%5D=Match&page%5Bsize%5D=2',
      headers: { cookie: admin.cookie },
    });
    const firstBody = first.json<AccountListResponse>();
    const second = await app.inject({
      url: firstBody.links.next ?? '',
      headers: { cookie: admin.cookie },
    });

    assert.ok(firstBody.links.next?.includes('filter'), 'the link MUST carry the filter forward');
    assert.deepEqual(
      [
        ...firstBody.data.map((account) => account.attributes.name),
        ...second.json<AccountListResponse>().data.map((account) => account.attributes.name),
      ],
      ['Match 4', 'Match 3', 'Match 2', 'Match 1'],
    );
  });

  // Seeking with it would answer a confidently wrong list: a valid position in
  // one filtered ordering, read as a position in another.
  test('a cursor replayed under different filters is refused', async () => {
    const admin = await loginAsAdmin(app);
    await seed([
      { name: 'An admin', email: 'a@example.com', role: 'admin' },
      { name: 'First user', email: 'u1@example.com' },
      { name: 'Second user', email: 'u2@example.com' },
    ]);

    const first = await app.inject({
      url: '/v1/users?filter%5Brole%5D=user&page%5Bsize%5D=1',
      headers: { cookie: admin.cookie },
    });
    const next = first.json<AccountListResponse>().links.next ?? '';
    const replayed = next.replace('filter%5Brole%5D=user', 'filter%5Brole%5D=admin');

    const response = await app.inject({ url: replayed, headers: { cookie: admin.cookie } });

    assert.equal(response.statusCode, 400);
    assert.equal(response.json<ErrorResponse>().errors[0]?.code, 'ERR_CURSOR_STALE');
  });
});
