/* oxlint-disable typescript/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { AppInstance } from '@api/app.js';
import { users } from '@api/db/schema/index.js';
import {
  loginAs,
  postHotel,
  registerUser,
  resetState,
  sessionCookie,
  startTestApp,
} from '@tests/helpers.js';
import { env } from '@api/utils/index.js';
import type { ErrorResponse, HotelResponse, SessionResponse } from '@tests/types.js';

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

  const valid = { email: 'owner@example.com', name: 'Owner', password: 'a good password' };

  test('registers an account and returns 201', async () => {
    const response = await register(valid);

    assert.equal(response.statusCode, 201);

    const body = response.json<SessionResponse>();
    assert.equal(body.email, 'owner@example.com');
    assert.equal(body.name, 'Owner');
    assert.match(body.id, /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/v);
  });

  // Registration MUST NOT be a path to the admin role.
  test('a new account is an ordinary user with no hotel', async () => {
    const response = await register(valid);
    const body = response.json<SessionResponse>();

    assert.equal(body.role, 'user');
    assert.equal(body.hotelId, null);
  });

  test('the response never carries the password hash', async () => {
    const response = await register(valid);

    assert.ok(!response.payload.includes('passwordHash'));
    assert.ok(!response.payload.includes('$argon2'));
    assert.ok(!response.payload.includes('a good password'));
  });

  // Script cannot read an httpOnly cookie, and no Domain keeps it host-only.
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

  test('rejects a missing name', async () => {
    const { name: _name, ...withoutName } = valid;
    const response = await register(withoutName);

    assert.equal(response.statusCode, 400);
  });

  test('rejects a blank name', async () => {
    const response = await register({ ...valid, name: '' });

    assert.equal(response.statusCode, 400);
  });

  test('rejects a whitespace-only name', async () => {
    const response = await register({ ...valid, name: '   ' });

    assert.equal(response.statusCode, 400);
  });

  test('stores the name trimmed', async () => {
    await register({ ...valid, name: '  Bob  ' });

    const [stored] = await app.db.select().from(users);

    assert.equal(stored?.name, 'Bob');
  });

  // The strict schema is what stops a caller choosing their own role or hotel.
  test('rejects a body that tries to set the role', async () => {
    const response = await register({ ...valid, role: 'admin' });

    assert.equal(response.statusCode, 400);
    const stored = await app.db.select().from(users);
    assert.equal(stored.length, 0);
  });

  // 12345678 is the discriminating case: it coerces to eight characters, so a
  // coercing body schema would satisfy the length rule and create the account.
  test('a password that is not a string is refused, not coerced', async () => {
    const response = await register({ ...valid, password: 12_345_678 });
    const stored = await app.db.select().from(users);

    assert.equal(response.statusCode, 400);
    assert.equal(stored.length, 0, 'no account MUST be created from a coerced credential');
  });

  test('rejects a body that tries to set a hotel', async () => {
    const response = await register({ ...valid, hotelId: '00000000-0000-4000-8000-000000000000' });

    assert.equal(response.statusCode, 400);
  });

  const login = async (payload: Record<string, unknown>) =>
    app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: { 'content-type': 'application/json' },
      payload,
    });

  // Login's schema has no name field and additionalProperties: false, so a
  // login call MUST NOT spread the full (register-shaped) valid object.
  const credentials = { email: valid.email, password: valid.password };

  test('logs in with the right password', async () => {
    await register(valid);

    const response = await login(credentials);

    assert.equal(response.statusCode, 200);
    const body = response.json<SessionResponse>();
    assert.equal(body.email, 'owner@example.com');
    assert.equal(body.name, 'Owner');
  });

  // Resolved fresh at login: `hotelId` is not carried over from a stored
  // column, and this is the one path that skips authenticate()'s own join.
  test('logging back in still reports the hotel owned since the last session', async () => {
    const registered = await register(valid);
    const auth = {
      cookie: sessionCookie(registered),
      csrfToken: registered.json<SessionResponse>().csrfToken,
    };
    const created = await postHotel(app, auth, { name: 'Seaview' });

    const response = await login(credentials);

    assert.equal(response.json<SessionResponse>().hotelId, created.json<HotelResponse>().data.id);
  });

  test('login sets a session cookie that authenticates', async () => {
    await register(valid);
    const response = await login(credentials);
    const me = await app.inject({
      url: '/v1/auth/me',
      headers: { cookie: sessionCookie(response) },
    });

    assert.equal(me.statusCode, 200);
    const body = me.json<SessionResponse>();
    assert.equal(body.email, 'owner@example.com');
    assert.equal(body.name, 'Owner');
  });

  // The two failures MUST be indistinguishable, or the endpoint reports which
  // addresses have accounts.
  test('a wrong password and an unknown address answer identically', async () => {
    await register(valid);

    const wrongPassword = await login({ ...credentials, password: 'not the password' });
    const unknownEmail = await login({ email: 'nobody@example.com', password: 'a good password' });

    assert.equal(wrongPassword.statusCode, 401);
    assert.equal(unknownEmail.statusCode, 401);

    const [first] = wrongPassword.json<ErrorResponse>().errors;
    const [second] = unknownEmail.json<ErrorResponse>().errors;
    assert.equal(first?.detail, second?.detail);
    assert.equal(first?.title, second?.title);
  });

  test('login is case-insensitive on the address', async () => {
    await register(valid);

    const response = await login({ ...credentials, email: 'OWNER@EXAMPLE.COM' });

    assert.equal(response.statusCode, 200);
  });

  test('login never returns the hash', async () => {
    await register(valid);

    const response = await login(credentials);

    assert.ok(!response.payload.includes('passwordHash'));
    assert.ok(!response.payload.includes('$argon2'));
  });

  test('me reports the caller and a csrf token', async () => {
    const { cookie } = await registerUser(app);

    const response = await app.inject({ url: '/v1/auth/me', headers: { cookie } });

    assert.equal(response.statusCode, 200);

    const body = response.json<SessionResponse>();
    assert.equal(body.email, 'owner@example.com');
    assert.equal(body.name, 'Owner');
    assert.equal(body.hotelId, null);
    assert.ok(body.csrfToken.length > 0);
  });

  test('me refuses an anonymous caller', async () => {
    const response = await app.inject({ url: '/v1/auth/me' });

    assert.equal(response.statusCode, 401);
  });

  // Logout MUST end access at once, which a signed token cannot offer.
  test('logout ends the session immediately', async () => {
    const { cookie, csrfToken } = await loginAs(app);

    const loggedOut = await app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      headers: { cookie, 'x-csrf-token': csrfToken },
    });
    const after_ = await app.inject({ url: '/v1/auth/me', headers: { cookie } });

    assert.equal(loggedOut.statusCode, 204);
    assert.equal(loggedOut.payload, '', 'a 204 MUST carry no body');
    assert.equal(after_.statusCode, 401, 'the cookie MUST stop working at once');
  });

  test('logout refuses an anonymous caller', async () => {
    const response = await app.inject({ method: 'POST', url: '/v1/auth/logout' });

    assert.equal(response.statusCode, 401);
  });

  // A broken store fails silently, so this MUST assert a real 429 rather than
  // that some requests were allowed.
  test('repeated failed logins are throttled well before the global limit', async () => {
    await register(valid);

    const codes: number[] = [];

    // The global allowance is 100 a minute, so 30 attempts would never reach it.
    // Every 429 here therefore comes from login's own, stricter budget.
    for (let attempt = 0; attempt < 30; attempt++) {
      // oxlint-disable-next-line no-await-in-loop -- the limiter counts sequential requests
      const response = await login({ ...credentials, password: 'wrong' });
      codes.push(response.statusCode);
    }

    const rejected = codes.filter((code) => code === 401).length;
    const throttled = codes.filter((code) => code === 429).length;

    assert.equal(rejected, env.AUTH_RATE_LIMIT_MAX, 'the allowance MUST be exactly the limit');
    assert.equal(throttled, 30 - env.AUTH_RATE_LIMIT_MAX, 'every attempt after it MUST be 429');
  });

  test('the login limit does not spend the global allowance', async () => {
    await register(valid);

    for (let attempt = 0; attempt < 20; attempt++) {
      // oxlint-disable-next-line no-await-in-loop -- the limiter counts sequential requests
      await login({ ...credentials, password: 'wrong' });
    }

    // Not /health, which is exempt and would pass whether counters were shared.
    // This answers 401 without a session; what matters is that it is not 429.
    const elsewhere = await app.inject({ url: '/v1/hotels/me' });

    assert.notEqual(elsewhere.statusCode, 429, 'login MUST NOT spend another route allowance');
  });

  // SameSite=lax already blocks a cross-site form POST, and a JSON-only API
  // cannot be reached by one. The token is defence in depth.
  test('a mutating request without the csrf token is refused', async () => {
    const { cookie } = await registerUser(app);

    const response = await app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      headers: { cookie },
    });

    assert.equal(response.statusCode, 403);
  });

  test('a mutating request with the csrf token succeeds', async () => {
    const { cookie, csrfToken } = await loginAs(app);

    const response = await app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      headers: { cookie, 'x-csrf-token': csrfToken },
    });

    assert.equal(response.statusCode, 204);
  });

  // A token is bound to one session, so one caller's cannot be replayed against
  // another's cookie.
  test('another session token does not work', async () => {
    const mine = await loginAs(app);
    const theirs = await loginAs(app, 'other@example.com');

    const response = await app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      headers: { cookie: mine.cookie, 'x-csrf-token': theirs.csrfToken },
    });

    assert.equal(response.statusCode, 403);
  });

  test('an empty csrf header is refused', async () => {
    const { cookie } = await loginAs(app);

    const response = await app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      headers: { cookie, 'x-csrf-token': '' },
    });

    assert.equal(response.statusCode, 403);
  });

  // There is no session to protect yet, so requiring a token would make the
  // endpoints unusable.
  test('register and login need no csrf token', async () => {
    const registered = await register(valid);
    const loggedIn = await login(credentials);

    assert.equal(registered.statusCode, 201);
    assert.equal(loggedIn.statusCode, 200);
  });

  test('a safe method needs no csrf token', async () => {
    const { cookie } = await loginAs(app);

    const response = await app.inject({ url: '/v1/auth/me', headers: { cookie } });

    assert.equal(response.statusCode, 200);
  });

  test('login hands back the token the client will need', async () => {
    await register(valid);

    const response = await login(credentials);

    assert.ok(response.json<SessionResponse>().csrfToken.length > 0);
  });

  // Registering signs the caller in, so it MUST also hand over what the next
  // request needs. Otherwise the first POST after signup always fails.
  test('register hands back the token too', async () => {
    const response = await register(valid);

    assert.ok(response.json<SessionResponse>().csrfToken.length > 0);
  });

  // Register has to say an address is taken, so the disclosure is bounded by its
  // own allowance rather than avoided.
  test('repeated registrations are throttled, so it is not an enumeration oracle', async () => {
    const codes: number[] = [];

    for (let attempt = 0; attempt < 20; attempt++) {
      // oxlint-disable-next-line no-await-in-loop -- the limiter counts sequential requests
      const response = await register({ ...valid, email: `probe${attempt}@example.com` });
      codes.push(response.statusCode);
    }

    const throttled = codes.filter((code) => code === 429).length;

    assert.equal(throttled, 20 - env.AUTH_RATE_LIMIT_MAX, 'register MUST have its own allowance');
  });

  test('register and login are counted separately', async () => {
    for (let attempt = 0; attempt < env.AUTH_RATE_LIMIT_MAX; attempt++) {
      // oxlint-disable-next-line no-await-in-loop -- the limiter counts sequential requests
      await register({ ...valid, email: `probe${attempt}@example.com` });
    }

    // Spending register's allowance MUST NOT lock anyone out of logging in.
    const response = await login({ email: 'probe0@example.com', password: valid.password });

    assert.equal(response.statusCode, 200);
  });

  // Max-Age is absolute: without re-issuing it, an active user is logged out
  // SESSION_TTL_S after login while the session in redis is still alive.
  test('an authenticated request slides the cookie expiry forward', async () => {
    const { cookie } = await loginAs(app);

    const response = await app.inject({ url: '/v1/auth/me', headers: { cookie } });
    const raw = response.headers['set-cookie'];
    const header = String(Array.isArray(raw) ? raw.join('') : raw);

    assert.match(header, /^sid=/v, 'every authenticated response MUST re-issue the cookie');
    assert.match(header, new RegExp(`max-age=${env.SESSION_TTL_S}`, 'iv'));
  });

  test('logout still clears the cookie despite the refresh', async () => {
    const { cookie, csrfToken } = await loginAs(app);

    const response = await app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      headers: { cookie, 'x-csrf-token': csrfToken },
    });

    const raw = response.headers['set-cookie'];
    const headers = Array.isArray(raw) ? raw : [String(raw)];

    // The refresh runs in the preHandler and the clear in the handler, so the
    // last Set-Cookie for sid MUST be the expiring one.
    const last = headers.findLast((value) => value.startsWith('sid=')) ?? '';
    assert.match(last, /max-age=0|expires=/iv, 'the final sid cookie MUST expire it');
  });

  test('a 409 says what was wrong without confirming anything else', async () => {
    await register(valid);

    const response = await register(valid);

    assert.match(String(response.json<ErrorResponse>().errors[0]?.detail), /already registered/iv);
  });
});
