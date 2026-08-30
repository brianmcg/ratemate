/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { AppInstance } from '@api/app.js';
import { createHotel, loginAs, resetState, startTestApp, type TestAuth } from '@tests/helpers.js';
import type { ErrorResponse, RoomListResponse, RoomResponse } from '@tests/types.js';

describe('rooms routes', () => {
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

  // An account with a hotel. Rooms are reachable only through one.
  const owner = async (email = 'owner@example.com', name = 'Seaview') => {
    const auth = await loginAs(app, email);
    const hotel = await createHotel(app, auth, name);

    return { ...auth, hotelId: hotel.id };
  };

  const post = async (auth: TestAuth, payload: Record<string, unknown>) =>
    app.inject({
      method: 'POST',
      url: '/v1/hotels/me/rooms',
      headers: {
        cookie: auth.cookie,
        'x-csrf-token': auth.csrfToken,
        'content-type': 'application/json',
      },
      payload,
    });

  const addRoom = async (auth: TestAuth, number: number, beds = 2) => {
    const response = await post(auth, { number, beds });
    assert.equal(response.statusCode, 201, response.payload);
    return response.json<RoomResponse>();
  };

  // Regression: with ajv coercing the body, `true` became room number 1 and the
  // string "5" became 5. A JSON body already carries types; only the query
  // string needs coercing.
  test('a room number that is not an integer is refused, not coerced', async () => {
    const auth = await owner();

    const asBoolean = await post(auth, { number: true, beds: 2 });
    const asString = await post(auth, { number: '5', beds: 2 });
    const listed = await app.inject({
      url: '/v1/hotels/me/rooms',
      headers: { cookie: auth.cookie },
    });

    assert.equal(asBoolean.statusCode, 400);
    assert.equal(asString.statusCode, 400);
    assert.equal(listed.json<RoomListResponse>().items.length, 0, 'neither MUST be stored');
  });

  // Both columns are 32-bit integers, so an unbounded schema let Postgres raise
  // on overflow: a value the schema could refuse arrived as a 500 instead. The
  // update body inherits the bound through Type.Partial.
  test('a room value past the column limit is a 400, not a 500', async () => {
    const auth = await owner();
    const tooBig = 2_147_483_648;

    const number = await post(auth, { number: tooBig, beds: 2 });
    const beds = await post(auth, { number: 7, beds: tooBig });
    const room = await addRoom(auth, 900);
    const patched = await app.inject({
      method: 'PATCH',
      url: `/v1/hotels/me/rooms/${room.id}`,
      headers: {
        cookie: auth.cookie,
        'x-csrf-token': auth.csrfToken,
        'content-type': 'application/json',
      },
      payload: { beds: tooBig },
    });

    assert.equal(number.statusCode, 400, number.payload);
    assert.equal(beds.statusCode, 400, beds.payload);
    assert.equal(patched.statusCode, 400, patched.payload);
    assert.equal(number.json<ErrorResponse>().code, 'FST_ERR_VALIDATION');
  });

  test('creates a room in the caller own hotel', async () => {
    const auth = await owner();

    const response = await post(auth, { number: 101, beds: 2 });

    assert.equal(response.statusCode, 201);

    const body = response.json<RoomResponse>();
    assert.equal(body.number, 101);
    assert.equal(body.hotelId, auth.hotelId, 'scope MUST come from the session');
  });

  // The route takes no hotel id at all, so this cannot even be attempted.
  test('rejects a body carrying a hotel id', async () => {
    const auth = await owner();
    const other = await owner('other@example.com', 'Hillside');

    const response = await post(auth, { hotelId: other.hotelId, number: 101, beds: 2 });

    assert.equal(response.statusCode, 400);
  });

  test('rejects an unknown field', async () => {
    const auth = await owner();

    const response = await post(auth, { number: 1, beds: 1, sneaky: true });

    assert.equal(response.statusCode, 400);
  });

  test('rejects a non-positive bed count', async () => {
    const auth = await owner();

    const zero = await post(auth, { number: 1, beds: 0 });
    const negative = await post(auth, { number: 1, beds: -1 });

    assert.equal(zero.statusCode, 400);
    assert.equal(negative.statusCode, 400);
  });

  test('creating needs a session, a hotel and a csrf token', async () => {
    const hotelless = await loginAs(app, 'nohotel@example.com');
    const auth = await owner();

    const anonymous = await app.inject({
      method: 'POST',
      url: '/v1/hotels/me/rooms',
      headers: { 'content-type': 'application/json' },
      payload: { number: 1, beds: 1 },
    });
    const noHotel = await post(hotelless, { number: 1, beds: 1 });
    const noToken = await app.inject({
      method: 'POST',
      url: '/v1/hotels/me/rooms',
      headers: { cookie: auth.cookie, 'content-type': 'application/json' },
      payload: { number: 1, beds: 1 },
    });

    assert.equal(anonymous.statusCode, 401);
    assert.equal(noHotel.statusCode, 403);
    assert.equal(noToken.statusCode, 403);
  });

  test('reads a room back by id', async () => {
    const auth = await owner();
    const created = await addRoom(auth, 202);

    const response = await app.inject({
      url: `/v1/hotels/me/rooms/${created.id}`,
      headers: { cookie: auth.cookie },
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json<RoomResponse>().number, 202);
  });

  // The whole point of the work. Existence is not disclosed, so this is 404
  // rather than 403.
  test('another hotel room cannot be read', async () => {
    const mine = await owner('first@example.com', 'Seaview');
    const theirs = await owner('second@example.com', 'Hillside');
    const room = await addRoom(theirs, 101);

    const response = await app.inject({
      url: `/v1/hotels/me/rooms/${room.id}`,
      headers: { cookie: mine.cookie },
    });

    assert.equal(response.statusCode, 404, 'MUST be 404, not 403: existence is not disclosed');
  });

  test('another hotel room cannot be patched', async () => {
    const mine = await owner('first@example.com', 'Seaview');
    const theirs = await owner('second@example.com', 'Hillside');
    const room = await addRoom(theirs, 101);

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/hotels/me/rooms/${room.id}`,
      headers: {
        cookie: mine.cookie,
        'x-csrf-token': mine.csrfToken,
        'content-type': 'application/json',
      },
      payload: { beds: 9 },
    });

    const untouched = await app.inject({
      url: `/v1/hotels/me/rooms/${room.id}`,
      headers: { cookie: theirs.cookie },
    });

    assert.equal(response.statusCode, 404);
    assert.equal(untouched.json<RoomResponse>().beds, 2, 'the row MUST be unchanged');
  });

  test('another hotel room cannot be deleted', async () => {
    const mine = await owner('first@example.com', 'Seaview');
    const theirs = await owner('second@example.com', 'Hillside');
    const room = await addRoom(theirs, 101);

    const response = await app.inject({
      method: 'DELETE',
      url: `/v1/hotels/me/rooms/${room.id}`,
      headers: { cookie: mine.cookie, 'x-csrf-token': mine.csrfToken },
    });

    const survivor = await app.inject({
      url: `/v1/hotels/me/rooms/${room.id}`,
      headers: { cookie: theirs.cookie },
    });

    assert.equal(response.statusCode, 404);
    assert.equal(survivor.statusCode, 200, 'the row MUST survive');
  });

  test('404s for an id that does not exist', async () => {
    const auth = await owner();

    const response = await app.inject({
      url: '/v1/hotels/me/rooms/00000000-0000-4000-8000-000000000000',
      headers: { cookie: auth.cookie },
    });

    assert.equal(response.statusCode, 404);
    assert.equal(response.json<ErrorResponse>().message, 'Room not found');
  });

  test('400s for an id that is not a uuid', async () => {
    const auth = await owner();

    const response = await app.inject({
      url: '/v1/hotels/me/rooms/not-a-uuid',
      headers: { cookie: auth.cookie },
    });

    assert.equal(response.statusCode, 400);
  });

  test('patches a single field and leaves the rest alone', async () => {
    const auth = await owner();
    const created = await addRoom(auth, 303);

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/hotels/me/rooms/${created.id}`,
      headers: {
        cookie: auth.cookie,
        'x-csrf-token': auth.csrfToken,
        'content-type': 'application/json',
      },
      payload: { beds: 4 },
    });

    assert.equal(response.statusCode, 200);

    const body = response.json<RoomResponse>();
    assert.equal(body.beds, 4);
    assert.equal(body.number, 303, 'number should be untouched');
    assert.equal(body.hotelId, auth.hotelId, 'a patch MUST NOT move a room between hotels');
  });

  test('rejects a patch that carries a hotel id', async () => {
    const auth = await owner();
    const other = await owner('other@example.com', 'Hillside');
    const created = await addRoom(auth, 101);

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/hotels/me/rooms/${created.id}`,
      headers: {
        cookie: auth.cookie,
        'x-csrf-token': auth.csrfToken,
        'content-type': 'application/json',
      },
      payload: { hotelId: other.hotelId },
    });

    assert.equal(response.statusCode, 400);
  });

  test('rejects an empty patch body', async () => {
    const auth = await owner();
    const created = await addRoom(auth, 404);

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/hotels/me/rooms/${created.id}`,
      headers: {
        cookie: auth.cookie,
        'x-csrf-token': auth.csrfToken,
        'content-type': 'application/json',
      },
      payload: {},
    });

    assert.equal(response.statusCode, 400);
  });

  test('deletes a room, and the row is really gone', async () => {
    const auth = await owner();
    const created = await addRoom(auth, 505);

    const remove = async () =>
      app.inject({
        method: 'DELETE',
        url: `/v1/hotels/me/rooms/${created.id}`,
        headers: { cookie: auth.cookie, 'x-csrf-token': auth.csrfToken },
      });

    const deleted = await remove();
    const readBack = await app.inject({
      url: `/v1/hotels/me/rooms/${created.id}`,
      headers: { cookie: auth.cookie },
    });
    const deletedAgain = await remove();

    assert.equal(deleted.statusCode, 204);
    assert.equal(deleted.payload, '', 'a 204 MUST carry no body');
    assert.equal(readBack.statusCode, 404);
    assert.equal(deletedAgain.statusCode, 404);
  });

  test('lists rooms oldest first, and paginates', async () => {
    const auth = await owner();
    await addRoom(auth, 1);
    await addRoom(auth, 2);
    await addRoom(auth, 3);

    const all = await app.inject({ url: '/v1/hotels/me/rooms', headers: { cookie: auth.cookie } });
    assert.equal(all.statusCode, 200);
    assert.deepEqual(
      all.json<RoomListResponse>().items.map((room) => room.number),
      [1, 2, 3],
    );

    // A cursor from the first page, not an offset. Paging is a seek.
    const first = await app.inject({
      url: '/v1/hotels/me/rooms?limit=2',
      headers: { cookie: auth.cookie },
    });
    const firstPage = first.json<RoomListResponse>();

    assert.deepEqual(
      firstPage.items.map((room) => room.number),
      [1, 2],
    );
    assert.equal(firstPage.hasMore, true);

    const second = await app.inject({
      url: `/v1/hotels/me/rooms?limit=2&cursor=${encodeURIComponent(firstPage.nextCursor ?? '')}`,
      headers: { cookie: auth.cookie },
    });
    const secondPage = second.json<RoomListResponse>();

    assert.deepEqual(
      secondPage.items.map((room) => room.number),
      [3],
    );
    assert.equal(secondPage.hasMore, false, 'the last page MUST say so');
    assert.equal(secondPage.nextCursor, null);
  });

  // A row inserted before the reader's position is what breaks offset paging.
  // A cursor holds a value, so it cannot be shifted by one.
  test('paging is not disturbed by rows inserted behind the reader', async () => {
    const auth = await owner();
    await addRoom(auth, 1);
    await addRoom(auth, 2);
    await addRoom(auth, 3);

    const first = await app.inject({
      url: '/v1/hotels/me/rooms?limit=2',
      headers: { cookie: auth.cookie },
    });
    const firstPage = first.json<RoomListResponse>();

    // Arrives after the reader has page one, and sorts after it.
    await addRoom(auth, 4);

    const second = await app.inject({
      url: `/v1/hotels/me/rooms?limit=2&cursor=${encodeURIComponent(firstPage.nextCursor ?? '')}`,
      headers: { cookie: auth.cookie },
    });

    const seen = [
      ...firstPage.items.map((room) => room.number),
      ...second.json<RoomListResponse>().items.map((room) => room.number),
    ];

    assert.deepEqual(seen, [1, 2, 3, 4], 'every row exactly once, no duplicate and no gap');
  });

  test('a malformed cursor is refused rather than reaching a query', async () => {
    const auth = await owner();

    const response = await app.inject({
      url: '/v1/hotels/me/rooms?cursor=not-a-real-cursor',
      headers: { cookie: auth.cookie },
    });

    assert.equal(response.statusCode, 400);
    assert.equal(response.json<ErrorResponse>().code, 'ERR_INVALID_CURSOR');
  });

  test('offset is no longer accepted', async () => {
    const auth = await owner();

    const response = await app.inject({
      url: '/v1/hotels/me/rooms?offset=10',
      headers: { cookie: auth.cookie },
    });

    assert.equal(response.statusCode, 400);
  });

  // Scope MUST reach the count as well as the page, or a caller learns how many
  // rooms every other hotel has.
  test('the list and its total cover only the caller own hotel', async () => {
    const mine = await owner('first@example.com', 'Seaview');
    const theirs = await owner('second@example.com', 'Hillside');
    await addRoom(mine, 1);
    await addRoom(mine, 2);
    await addRoom(theirs, 1);
    await addRoom(theirs, 2);
    await addRoom(theirs, 3);

    const response = await app.inject({
      url: '/v1/hotels/me/rooms?includeTotal=true',
      headers: { cookie: mine.cookie },
    });
    const body = response.json<RoomListResponse>();

    assert.deepEqual(
      body.items.map((room) => room.number),
      [1, 2],
    );
    assert.equal(body.total, 2, 'the total MUST NOT count another hotel rooms');
  });

  test('an empty hotel lists as an empty page with no next cursor', async () => {
    const auth = await owner();

    const response = await app.inject({
      url: '/v1/hotels/me/rooms',
      headers: { cookie: auth.cookie },
    });

    assert.deepEqual(response.json<RoomListResponse>(), {
      items: [],
      nextCursor: null,
      hasMore: false,
    });
  });

  // A query parameter is client input, so it MUST NOT be able to name a hotel.
  test('rejects a hotel id in the query string', async () => {
    const mine = await owner('first@example.com', 'Seaview');
    const theirs = await owner('second@example.com', 'Hillside');

    const response = await app.inject({
      url: `/v1/hotels/me/rooms?hotelId=${theirs.hotelId}`,
      headers: { cookie: mine.cookie },
    });

    assert.equal(response.statusCode, 400);
  });

  test('listing needs a session and a hotel', async () => {
    const hotelless = await loginAs(app, 'nohotel@example.com');

    const anonymous = await app.inject({ url: '/v1/hotels/me/rooms' });
    const noHotel = await app.inject({
      url: '/v1/hotels/me/rooms',
      headers: { cookie: hotelless.cookie },
    });

    assert.equal(anonymous.statusCode, 401);
    assert.equal(noHotel.statusCode, 403);
  });

  test('rejects a duplicate room number in the same hotel with 409, not 500', async () => {
    const auth = await owner();
    await addRoom(auth, 101);

    const duplicate = await post(auth, { number: 101, beds: 4 });

    assert.equal(duplicate.statusCode, 409);
    assert.match(duplicate.json<ErrorResponse>().message, /101/v);
  });

  // The unique index is scoped to the hotel.
  test('two hotels may each hold a room 101', async () => {
    const mine = await owner('first@example.com', 'Seaview');
    const theirs = await owner('second@example.com', 'Hillside');
    await addRoom(mine, 101);

    const response = await post(theirs, { number: 101, beds: 2 });

    assert.equal(response.statusCode, 201);
  });

  test('rejects a patch onto a number another room in the hotel already has', async () => {
    const auth = await owner();
    await addRoom(auth, 201);
    const second = await addRoom(auth, 202);

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/hotels/me/rooms/${second.id}`,
      headers: {
        cookie: auth.cookie,
        'x-csrf-token': auth.csrfToken,
        'content-type': 'application/json',
      },
      payload: { number: 201 },
    });

    assert.equal(response.statusCode, 409);
  });

  // `includeTotal` takes the two spellings JSON has for a boolean and no
  // others: a query string carries only text, and ajv coerces `true` and
  // `false` from it. `1`, `yes` and `on` are conventions no schema states, so
  // they are a 400 rather than a guess. Pinned because the accepted set is a
  // contract, and one that widens or narrows unnoticed is how a caller's
  // request quietly changes answer.
  test('includeTotal takes true and false, and no other spelling', async () => {
    const auth = await owner();

    const asked = async (value: string) =>
      app.inject({
        url: `/v1/hotels/me/rooms?includeTotal=${value}`,
        headers: { cookie: auth.cookie },
      });

    const enabled = await asked('true');
    const disabled = await asked('false');

    assert.equal(enabled.statusCode, 200);
    assert.equal(enabled.json<RoomListResponse>().total, 0, 'true MUST pay for the count');
    assert.equal(disabled.statusCode, 200);
    assert.equal(disabled.json<RoomListResponse>().total, undefined);

    const others = ['1', '0', 'yes', 'no', 'on', 'off', 'TRUE'];
    const responses = await Promise.all(others.map(async (value) => asked(value)));
    const refused = responses.map((response, index) => `${others[index]}: ${response.statusCode}`);

    assert.deepEqual(
      refused,
      others.map((value) => `${value}: 400`),
      'only true and false are accepted spellings',
    );
  });

  test('rejects a limit outside the allowed range', async () => {
    const auth = await owner();

    const tooSmall = await app.inject({
      url: '/v1/hotels/me/rooms?limit=0',
      headers: { cookie: auth.cookie },
    });
    const tooLarge = await app.inject({
      url: '/v1/hotels/me/rooms?limit=101',
      headers: { cookie: auth.cookie },
    });

    assert.equal(tooSmall.statusCode, 400);
    assert.equal(tooLarge.statusCode, 400);
  });
});
