/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { AppInstance } from '@api/app.js';
import { hotels } from '@api/db/schema/index.js';
import { loginAs, resetState, startTestApp } from '@api/test/helpers.js';
import type { HotelResponse, SessionResponse } from '@api/test/types.js';

describe('own hotel routes', () => {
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

  const createHotel = async (
    auth: { cookie: string; csrfToken: string },
    payload?: Record<string, unknown>,
  ) =>
    app.inject({
      method: 'POST',
      url: '/v1/hotel',
      headers: {
        cookie: auth.cookie,
        'x-csrf-token': auth.csrfToken,
        'content-type': 'application/json',
      },
      payload: payload ?? { name: 'Seaview' },
    });

  test('creates the hotel and returns 201', async () => {
    const auth = await loginAs(app);

    const response = await createHotel(auth);

    assert.equal(response.statusCode, 201);
    assert.equal(response.json<HotelResponse>().name, 'Seaview');
  });

  // The account is bound to the hotel it creates.
  test('creating a hotel attaches it to the caller', async () => {
    const auth = await loginAs(app);
    const created = await createHotel(auth);

    const me = await app.inject({ url: '/v1/auth/me', headers: { cookie: auth.cookie } });

    assert.equal(me.json<SessionResponse>().hotelId, created.json<HotelResponse>().id);
  });

  // Zero or one, never two.
  test('a second hotel is refused', async () => {
    const auth = await loginAs(app);
    await createHotel(auth);

    const response = await createHotel(auth, { name: 'Hillside' });

    assert.equal(response.statusCode, 409);

    const stored = await app.db.select().from(hotels);
    assert.equal(stored.length, 1, 'the refused hotel MUST NOT be left behind');
  });

  // The claim is an UPDATE guarded by `hotel_id IS NULL`, not a prior SELECT.
  // A check-then-write would let both of these through and leave one hotel
  // with no owner. The assertion holds whichever way they interleave.
  test('two simultaneous creates still leave exactly one hotel', async () => {
    const auth = await loginAs(app);

    const [first, second] = await Promise.all([
      createHotel(auth, { name: 'Seaview' }),
      createHotel(auth, { name: 'Hillside' }),
    ]);

    const codes = [first.statusCode, second.statusCode].toSorted((a, b) => a - b);
    const stored = await app.db.select().from(hotels);

    assert.deepEqual(codes, [201, 409]);
    assert.equal(stored.length, 1, 'the loser MUST NOT leave an ownerless hotel behind');
  });

  test('an anonymous caller cannot create a hotel', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/hotel',
      headers: { 'content-type': 'application/json' },
      payload: { name: 'Seaview' },
    });

    assert.equal(response.statusCode, 401);
  });

  test('creating without the csrf token is refused', async () => {
    const auth = await loginAs(app);

    const response = await app.inject({
      method: 'POST',
      url: '/v1/hotel',
      headers: { cookie: auth.cookie, 'content-type': 'application/json' },
      payload: { name: 'Seaview' },
    });

    assert.equal(response.statusCode, 403);
  });

  test('rejects an empty name', async () => {
    const auth = await loginAs(app);

    const response = await createHotel(auth, { name: ' ' });

    assert.equal(response.statusCode, 400);
  });

  // The route takes no hotel id, so the strict schema is what proves it.
  test('rejects a body carrying an id', async () => {
    const auth = await loginAs(app);

    const response = await createHotel(auth, {
      name: 'Seaview',
      id: '00000000-0000-4000-8000-000000000000',
    });

    assert.equal(response.statusCode, 400);
  });

  test('reads the caller own hotel back', async () => {
    const auth = await loginAs(app);
    await createHotel(auth);

    const response = await app.inject({ url: '/v1/hotel', headers: { cookie: auth.cookie } });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json<HotelResponse>().name, 'Seaview');
  });

  // There is no id in the path, so one account cannot ask for another's.
  test('each account reads only its own', async () => {
    const first = await loginAs(app, 'first@example.com');
    const second = await loginAs(app, 'second@example.com');
    await createHotel(first, { name: 'Seaview' });
    await createHotel(second, { name: 'Hillside' });

    const mine = await app.inject({ url: '/v1/hotel', headers: { cookie: first.cookie } });
    const theirs = await app.inject({ url: '/v1/hotel', headers: { cookie: second.cookie } });

    assert.equal(mine.json<HotelResponse>().name, 'Seaview');
    assert.equal(theirs.json<HotelResponse>().name, 'Hillside');
  });

  test('an account with no hotel yet is refused', async () => {
    const auth = await loginAs(app);

    const response = await app.inject({ url: '/v1/hotel', headers: { cookie: auth.cookie } });

    assert.equal(response.statusCode, 403);
  });

  test('an anonymous caller cannot read a hotel', async () => {
    const response = await app.inject({ url: '/v1/hotel' });

    assert.equal(response.statusCode, 401);
  });

  const rename = async (auth: { cookie: string; csrfToken: string }, name: unknown) =>
    app.inject({
      method: 'PATCH',
      url: '/v1/hotel',
      headers: {
        cookie: auth.cookie,
        'x-csrf-token': auth.csrfToken,
        'content-type': 'application/json',
      },
      payload: { name },
    });

  const remove = async (auth: { cookie: string; csrfToken: string }) =>
    app.inject({
      method: 'DELETE',
      url: '/v1/hotel',
      headers: { cookie: auth.cookie, 'x-csrf-token': auth.csrfToken },
    });

  const addRoom = async (hotelId: string, number: number) =>
    app.inject({
      method: 'POST',
      url: '/v1/rooms',
      headers: { 'content-type': 'application/json' },
      payload: { hotelId, number, beds: 2 },
    });

  test('renames the hotel', async () => {
    const auth = await loginAs(app);
    await createHotel(auth);

    const response = await rename(auth, 'The Grand');

    assert.equal(response.statusCode, 200);
    assert.equal(response.json<HotelResponse>().name, 'The Grand');
  });

  test('a rename touches only the caller own hotel', async () => {
    const first = await loginAs(app, 'first@example.com');
    const second = await loginAs(app, 'second@example.com');
    await createHotel(first, { name: 'Seaview' });
    await createHotel(second, { name: 'Hillside' });

    await rename(first, 'Renamed');

    const theirs = await app.inject({ url: '/v1/hotel', headers: { cookie: second.cookie } });
    assert.equal(theirs.json<HotelResponse>().name, 'Hillside');
  });

  test('rejects an empty rename', async () => {
    const auth = await loginAs(app);
    await createHotel(auth);

    const response = await rename(auth, ' ');

    assert.equal(response.statusCode, 400);
  });

  test('a rename needs a session, a hotel and a csrf token', async () => {
    const auth = await loginAs(app);

    const noHotel = await rename(auth, 'The Grand');
    await createHotel(auth);
    const anonymous = await app.inject({
      method: 'PATCH',
      url: '/v1/hotel',
      headers: { 'content-type': 'application/json' },
      payload: { name: 'The Grand' },
    });
    const noToken = await app.inject({
      method: 'PATCH',
      url: '/v1/hotel',
      headers: { cookie: auth.cookie, 'content-type': 'application/json' },
      payload: { name: 'The Grand' },
    });

    assert.equal(noHotel.statusCode, 403);
    assert.equal(anonymous.statusCode, 401);
    assert.equal(noToken.statusCode, 403);
  });

  test('deletes the hotel', async () => {
    const auth = await loginAs(app);
    await createHotel(auth);

    const response = await remove(auth);

    const stored = await app.db.select().from(hotels);

    assert.equal(response.statusCode, 204);
    assert.equal(stored.length, 0);
  });

  // ON DELETE SET NULL: the account survives its hotel and returns to zero.
  test('deleting frees the owner rather than deleting them', async () => {
    const auth = await loginAs(app);
    await createHotel(auth);

    await remove(auth);

    const me = await app.inject({ url: '/v1/auth/me', headers: { cookie: auth.cookie } });
    assert.equal(me.statusCode, 200, 'the account MUST survive');
    assert.equal(me.json<SessionResponse>().hotelId, null);
  });

  // Zero or one is a current state, not a lifetime cap.
  test('the owner may create another afterwards', async () => {
    const auth = await loginAs(app);
    await createHotel(auth, { name: 'Seaview' });
    await remove(auth);

    const response = await createHotel(auth, { name: 'Hillside' });

    assert.equal(response.statusCode, 201);
    assert.equal(response.json<HotelResponse>().name, 'Hillside');
  });

  // ON DELETE CASCADE, decided when ownership was settled.
  test('deleting takes the hotel rooms with it', async () => {
    const auth = await loginAs(app);
    const hotel = await createHotel(auth);
    const room = await addRoom(hotel.json<HotelResponse>().id, 101);
    assert.equal(room.statusCode, 201);

    await remove(auth);

    const readBack = await app.inject({ url: `/v1/rooms/${room.json<{ id: string }>().id}` });
    assert.equal(readBack.statusCode, 404);
  });

  test('deleting leaves another hotel rooms alone', async () => {
    const first = await loginAs(app, 'first@example.com');
    const second = await loginAs(app, 'second@example.com');
    const doomed = await createHotel(first, { name: 'Seaview' });
    const spared = await createHotel(second, { name: 'Hillside' });
    await addRoom(doomed.json<HotelResponse>().id, 101);
    const survivor = await addRoom(spared.json<HotelResponse>().id, 101);

    await remove(first);

    const readBack = await app.inject({ url: `/v1/rooms/${survivor.json<{ id: string }>().id}` });
    assert.equal(readBack.statusCode, 200);
  });

  test('a delete needs a session, a hotel and a csrf token', async () => {
    const auth = await loginAs(app);

    const noHotel = await remove(auth);
    await createHotel(auth);
    const anonymous = await app.inject({ method: 'DELETE', url: '/v1/hotel' });
    const noToken = await app.inject({
      method: 'DELETE',
      url: '/v1/hotel',
      headers: { cookie: auth.cookie },
    });

    assert.equal(noHotel.statusCode, 403);
    assert.equal(anonymous.statusCode, 401);
    assert.equal(noToken.statusCode, 403);
  });
});
