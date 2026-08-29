/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { AppInstance } from '@api/app.js';
import { users } from '@api/db/schema/index.js';
import { resetState, startTestApp } from '@api/test/helpers.js';
import type { ErrorResponse, UserResponse } from '@api/test/types.js';

describe('auth routes', () => {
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

  const register = async (payload: Record<string, unknown>) =>
    app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      headers: { 'content-type': 'application/json' },
      payload,
    });

  const valid = { email: 'owner@example.com', password: 'a good password' };

  test('registers an account and returns 201', async () => {
    const response = await register(valid);

    assert.equal(response.statusCode, 201);

    const body = response.json<UserResponse>();
    assert.equal(body.email, 'owner@example.com');
    assert.match(body.id, /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/v);
  });

  // Registration MUST NOT be a path to the admin role.
  test('a new account is an ordinary user with no hotel', async () => {
    const response = await register(valid);
    const body = response.json<UserResponse>();

    assert.equal(body.role, 'user');
    assert.equal(body.hotelId, null);
  });

  test('the response never carries the password hash', async () => {
    const response = await register(valid);

    assert.ok(!response.payload.includes('passwordHash'));
    assert.ok(!response.payload.includes('$argon2'));
    assert.ok(!response.payload.includes('a good password'));
  });

  // Script cannot read an httpOnly cookie. That is the reason sessions were
  // chosen over a token in localStorage. No Domain keeps it host-only.
  test('sets a host-only, script-unreadable session cookie', async () => {
    const response = await register(valid);
    const raw = response.headers['set-cookie'];
    const header = Array.isArray(raw) ? raw.join('') : String(raw);

    assert.match(header, /^sid=/v);
    assert.match(header, /httponly/iv);
    assert.match(header, /samesite=lax/iv);
    assert.match(header, /path=\//iv);
    assert.doesNotMatch(header, /domain=/iv, 'a Domain attribute would share it with subdomains');
  });

  test('stores the account, hashed', async () => {
    await register(valid);

    const [stored] = await app.db.select().from(users);

    assert.equal(stored?.email, 'owner@example.com');
    assert.notEqual(stored?.passwordHash, 'a good password');
  });

  test('a second registration on the same address is refused', async () => {
    await register(valid);

    const response = await register(valid);

    assert.equal(response.statusCode, 409);
  });

  // The unique index is on lower(email), so casing cannot register twice.
  test('a different casing is still the same address', async () => {
    await register(valid);

    const response = await register({ ...valid, email: 'Owner@Example.COM' });

    assert.equal(response.statusCode, 409);
    const stored = await app.db.select().from(users);
    assert.equal(stored.length, 1);
  });

  test('rejects a password that is too short', async () => {
    const response = await register({ ...valid, password: 'short' });

    assert.equal(response.statusCode, 400);
  });

  test('rejects an address that is not an email', async () => {
    const response = await register({ ...valid, email: 'not-an-email' });

    assert.equal(response.statusCode, 400);
  });

  // The strict schema is what stops a caller choosing their own role or hotel.
  test('rejects a body that tries to set the role', async () => {
    const response = await register({ ...valid, role: 'admin' });

    assert.equal(response.statusCode, 400);
    const stored = await app.db.select().from(users);
    assert.equal(stored.length, 0);
  });

  test('rejects a body that tries to set a hotel', async () => {
    const response = await register({ ...valid, hotelId: '00000000-0000-4000-8000-000000000000' });

    assert.equal(response.statusCode, 400);
  });

  test('a 409 says what was wrong without confirming anything else', async () => {
    await register(valid);

    const response = await register(valid);

    assert.match(response.json<ErrorResponse>().message, /already registered/iv);
  });
});
