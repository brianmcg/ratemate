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

  // Every users route but the collection takes no query at all. Dropping the
  // schema would not make them strict, it would make them unchecked — so the
  // refusal is asserted on each rather than assumed from the collection's.
  test('a query parameter no single-account route has is refused', async () => {
    const admin = await loginAsAdmin(app);
    const created = await createAccount(admin, { ...validBody, role: 'user' });
    const { id } = created.json<AccountResponse>().data;

    const reads = await Promise.all(
      ['sort=name', 'filter%5Bnope%5D=x', 'page%5Bsize%5D=1'].map(async (query) => ({
        query,
        response: await app.inject({
          url: `/v1/users/${id}?${query}`,
          headers: { cookie: admin.cookie },
        }),
      })),
    );

    for (const { query, response } of reads) {
      assert.equal(response.statusCode, 400, `GET /v1/users/:id?${query} MUST be refused`);
    }

    const create = await app.inject({
      method: 'POST',
      url: '/v1/users?sort=name',
      headers: jsonHeaders(admin),
      payload: accountDocument({ ...validBody, email: 'another@example.com', role: 'user' }),
    });
    const edit = await app.inject({
      method: 'PATCH',
      url: `/v1/users/${id}?sort=name`,
      headers: jsonHeaders(admin),
      payload: accountDocument({ name: 'Renamed' }, id),
    });
    const remove = await app.inject({
      method: 'DELETE',
      url: `/v1/users/${id}?sort=name`,
      headers: authHeaders(admin),
    });

    assert.equal(create.statusCode, 400, 'POST /v1/users?sort=name MUST be refused');
    assert.equal(edit.statusCode, 400, 'PATCH /v1/users/:id?sort=name MUST be refused');
    assert.equal(remove.statusCode, 400, 'DELETE /v1/users/:id?sort=name MUST be refused');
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

describe('searching the account listing', () => {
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

    return response
      .json<AccountListResponse>()
      .data.map((account) => account.attributes.name)
      .toSorted();
  };

  test('matches a name anywhere in it, ignoring case', async () => {
    const admin = await loginAsAdmin(app);
    await seed([
      { name: 'Adam', email: 'adam@example.com' },
      { name: 'Vlad', email: 'vlad@example.com' },
      { name: 'Someone', email: 'someone@example.com' },
    ]);

    // The operator's own account is named Admin, which contains "ad" too — and
    // is an admin, which the role column matches for the same reason.
    assert.deepEqual(await names(admin, 'filter%5Bq%5D=AD'), ['Adam', 'Admin', 'Vlad']);
  });

  // One box over every column: a row matches on any of them, so the search is
  // ORed where an ordinary pair of filters would be ANDed.
  test('matches an address the same text would not find in a name', async () => {
    const admin = await loginAsAdmin(app);
    await seed([
      { name: 'First', email: 'first@example.com' },
      { name: 'Second', email: 'second@elsewhere.com' },
    ]);

    assert.deepEqual(await names(admin, 'filter%5Bq%5D=ELSEWHERE'), ['Second']);
  });

  // The role is matched as the value it is stored and displayed as, so what
  // matched is legible from the row that came back.
  test('matches a role the same way it matches a name', async () => {
    const admin = await loginAsAdmin(app);
    await seed([
      { name: 'Quiet operator', email: 'q@example.com', role: 'admin' },
      { name: 'Ordinary', email: 'o@example.com' },
    ]);

    assert.deepEqual(await names(admin, 'filter%5Bq%5D=admin'), ['Admin', 'Quiet operator']);
  });

  // A wildcard typed into a search is text, not syntax: `%` matches a per cent
  // sign, and does not turn the search into "everything".
  test('treats a LIKE wildcard as the character it is', async () => {
    const admin = await loginAsAdmin(app);
    await seed([
      { name: '50% off', email: 'sale@example.com' },
      { name: 'Ordinary', email: 'ordinary@example.com' },
    ]);

    assert.deepEqual(await names(admin, 'filter%5Bq%5D=50%25'), ['50% off']);
    assert.deepEqual(await names(admin, 'filter%5Bq%5D=%25'), ['50% off']);
    assert.deepEqual(await names(admin, 'filter%5Bq%5D=_rdinary'), []);
  });

  test('an unknown filter is refused, not quietly ignored', async () => {
    const admin = await loginAsAdmin(app);

    const refused = ['filter%5Bnope%5D=x', 'filter%5Bname%5D=x', 'filter%5Brole%5D=admin'];
    const responses = await Promise.all(
      refused.map(async (query) =>
        app.inject({ url: `/v1/users?${query}`, headers: { cookie: admin.cookie } }),
      ),
    );

    assert.deepEqual(
      responses.map((response) => response.statusCode),
      refused.map(() => 400),
      'every parameter this collection does not offer MUST be refused',
    );
  });

  test('searches and pages together, and every page keeps the search', async () => {
    const admin = await loginAsAdmin(app);
    await seed(
      Array.from({ length: 5 }, (_, index) => ({
        name: `Match ${index}`,
        email: `match${index}@example.com`,
      })),
    );
    await seed([{ name: 'Other', email: 'other@example.com' }]);

    const first = await app.inject({
      url: '/v1/users?filter%5Bq%5D=Match&page%5Bsize%5D=2',
      headers: { cookie: admin.cookie },
    });
    const firstBody = first.json<AccountListResponse>();
    const second = await app.inject({
      url: firstBody.links.next ?? '',
      headers: { cookie: admin.cookie },
    });

    assert.ok(firstBody.links.next?.includes('filter'), 'the link MUST carry the search forward');
    assert.deepEqual(
      [
        ...firstBody.data.map((account) => account.attributes.name),
        ...second.json<AccountListResponse>().data.map((account) => account.attributes.name),
      ],
      ['Match 4', 'Match 3', 'Match 2', 'Match 1'],
    );
  });

  // Seeking with it would answer a confidently wrong list: a valid position in
  // one searched ordering, read as a position in another.
  // A hotel's owner can never own a second: `hotels.owner_id` is NOT NULL
  // UNIQUE, so an account holding one is not a choice a hotel form may offer.
  test('restricts to accounts that own no hotel', async () => {
    const admin = await loginAsAdmin(app);
    const owner = await loginAs(app, 'owner@example.com');
    await createHotel(app, owner, 'Seaview');
    await seed([{ name: 'Free', email: 'free@example.com' }]);

    const eligible = await names(admin, 'filter%5Bunassigned%5D=true');

    assert.ok(eligible.includes('Free'), 'an account with no hotel MUST be offered');
    assert.ok(!eligible.includes('Owner'), 'an account holding a hotel MUST NOT be');
    assert.ok(eligible.includes('Admin'), 'the operator owns no hotel, so it is eligible');
  });

  // ANDed, unlike the three columns inside `q` — two filters narrow. The hotel
  // owner's address matches the search, so only eligibility can exclude it.
  test('an eligibility filter and a search narrow together', async () => {
    const admin = await loginAsAdmin(app);
    const owner = await loginAs(app, 'adele@example.com');
    await createHotel(app, owner, 'Seaview');
    await seed([
      { name: 'Adam', email: 'adam@example.com' },
      { name: 'Someone', email: 'someone@example.com' },
    ]);

    assert.deepEqual(await names(admin, 'filter%5Bq%5D=ad&filter%5Bunassigned%5D=true'), [
      'Adam',
      'Admin',
    ]);
  });

  test('false restricts nothing, exactly as omitting it does', async () => {
    const admin = await loginAsAdmin(app);
    const owner = await loginAs(app, 'owner@example.com');
    await createHotel(app, owner, 'Seaview');

    assert.deepEqual(await names(admin, 'filter%5Bunassigned%5D=false'), await names(admin, ''));
  });

  test('a value that is not a boolean is refused, not read as false', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/users?filter%5Bunassigned%5D=maybe',
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 400);
  });

  // The first collection to carry two filters, so the first where a cursor can
  // be replayed under a genuinely different set rather than a different value.
  test('a cursor minted under a search alone is refused once eligibility is added', async () => {
    const admin = await loginAsAdmin(app);
    await seed([
      { name: 'Adam', email: 'adam@example.com' },
      { name: 'Adele', email: 'adele@example.com' },
      { name: 'Adrian', email: 'adrian@example.com' },
    ]);

    const first = await app.inject({
      url: '/v1/users?filter%5Bq%5D=ad&page%5Bsize%5D=1',
      headers: { cookie: admin.cookie },
    });
    const next = first.json<AccountListResponse>().links.next;

    assert.ok(next, 'a page with rows to spare MUST mint a cursor');

    const replayed = await app.inject({
      url: `${next}&filter%5Bunassigned%5D=true`,
      headers: { cookie: admin.cookie },
    });

    assert.equal(replayed.statusCode, 400);
    assert.equal(replayed.json<ErrorResponse>().errors[0]?.code, 'ERR_CURSOR_STALE');
  });

  test('a cursor replayed under a different search is refused', async () => {
    const admin = await loginAsAdmin(app);
    await seed([
      { name: 'Match one', email: 'one@example.com' },
      { name: 'Match two', email: 'two@example.com' },
    ]);

    const first = await app.inject({
      url: '/v1/users?filter%5Bq%5D=Match&page%5Bsize%5D=1',
      headers: { cookie: admin.cookie },
    });
    const next = first.json<AccountListResponse>().links.next ?? '';
    const replayed = next.replace('q%5D=Match', 'q%5D=Other');

    const response = await app.inject({ url: replayed, headers: { cookie: admin.cookie } });

    assert.equal(response.statusCode, 400);
    assert.equal(response.json<ErrorResponse>().errors[0]?.code, 'ERR_CURSOR_STALE');
  });
});
