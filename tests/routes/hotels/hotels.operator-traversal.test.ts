/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { AppInstance } from '@api/app.js';
import { rooms, users } from '@api/db/schema/index.js';
import {
  createHotel,
  loginAs,
  loginAsAdmin,
  readOwnHotel,
  resetState,
  startTestApp,
  type TestAuth,
} from '@tests/helpers.js';
import type {
  ErrorResponse,
  HotelListResponse,
  HotelResponse,
  RoomListResponse,
  RoomResponse,
} from '@tests/types.js';

// The operator moving through the whole /v1/hotels tree, not just the hotel
// resource: the listing, a hotel by id, and the rooms nested beneath it. There
// is no separate admin surface, so this is where the operator's reach over
// every hotel-scoped resource is covered. A resource added to the tree SHOULD
// gain its operator cases here rather than in a new file.
describe('the operator traversing the hotels tree', () => {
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

  // An ordinary account that owns a hotel with one room.
  const tenant = async (email: string, name: string) => {
    const auth = await loginAs(app, email);
    const hotel = await createHotel(app, auth, name);

    const room = await app.inject({
      method: 'POST',
      url: '/v1/hotels/me/rooms',
      headers: {
        cookie: auth.cookie,
        'x-csrf-token': auth.csrfToken,
        'content-type': 'application/json',
      },
      payload: { number: 101, beds: 2 },
    });
    assert.equal(room.statusCode, 201);

    return { ...auth, hotelId: hotel.id };
  };

  const asAdmin = (auth: TestAuth, extra: Record<string, string> = {}) => ({
    cookie: auth.cookie,
    'x-csrf-token': auth.csrfToken,
    ...extra,
  });

  test('lists every hotel, across owners', async () => {
    const first = await tenant('first@example.com', 'Seaview');
    const second = await tenant('second@example.com', 'Hillside');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/hotels?includeTotal=true',
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 200);

    const body = response.json<HotelListResponse>();
    assert.deepEqual(
      body.items.map((hotel) => hotel.id).toSorted(),
      [first.hotelId, second.hotelId].toSorted(),
    );
    assert.equal(body.total, 2);
  });

  // The threat this codebase actually has: a tenant names their hotel, and the
  // operator's screen is where that name is rendered alongside every other
  // tenant's. A payload here would run with an admin session, not the author's.
  // The API's job is to deliver it unaltered; encoding is the renderer's.
  test('a tenant name reaches the operator listing unaltered', async () => {
    const hostile = '<img src=x onerror=alert(document.cookie)>';
    const auth = await loginAs(app, 'first@example.com');
    await createHotel(app, auth, hostile);
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/hotels',
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.json<HotelListResponse>().items[0]?.name, hostile);
    assert.match(String(response.headers['content-type']), /^application\/json/v);
  });

  test('the listing paginates', async () => {
    await tenant('first@example.com', 'Seaview');
    await tenant('second@example.com', 'Hillside');
    await tenant('third@example.com', 'Lakeside');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/hotels?limit=1&includeTotal=true',
      headers: { cookie: admin.cookie },
    });
    const body = response.json<HotelListResponse>();

    assert.equal(body.items.length, 1);
    assert.equal(body.total, 3, 'the total counts every hotel, not the page');
    assert.equal(body.hasMore, true);
    assert.notEqual(body.nextCursor, null, 'a next page MUST be reachable');
  });

  // The operator's listing is one of the collections that grows first, so its
  // paging is worth proving rather than assuming from the rooms suite.
  test('pages the hotel listing with a cursor, seeing each hotel once', async () => {
    await tenant('first@example.com', 'Seaview');
    await tenant('second@example.com', 'Hillside');
    await tenant('third@example.com', 'Lakeside');
    const admin = await loginAsAdmin(app);

    const seen: string[] = [];
    // eslint-disable-next-line @typescript-eslint/no-restricted-types -- the wire carries JSON null on the last page
    let cursor: string | null = '';

    for (let page = 0; page < 5 && cursor !== null; page++) {
      const query: string = cursor === '' ? '' : `&cursor=${encodeURIComponent(cursor)}`;
      // eslint-disable-next-line no-await-in-loop -- paging is sequential by definition
      const response = await app.inject({
        url: `/v1/hotels?limit=2${query}`,
        headers: { cookie: admin.cookie },
      });
      const body = response.json<HotelListResponse>();
      seen.push(...body.items.map((hotel) => hotel.name));
      cursor = body.nextCursor;
    }

    assert.deepEqual(seen.toSorted(), ['Hillside', 'Lakeside', 'Seaview']);
    assert.equal(cursor, null, 'the walk MUST terminate');
  });

  test('a cursor issued for rooms is refused by the hotel listing', async () => {
    const owner = await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);
    const roomPage = await app.inject({
      url: `${roomsUrl(owner.hotelId)}?limit=1`,
      headers: { cookie: admin.cookie },
    });
    const roomCursor = roomPage.json<RoomListResponse>().nextCursor ?? '';

    const response = await app.inject({
      url: `/v1/hotels?cursor=${encodeURIComponent(roomCursor)}`,
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 400);
    assert.equal(response.json<ErrorResponse>().code, 'ERR_INVALID_CURSOR');
  });

  test('reads any hotel by id', async () => {
    const owner = await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: `/v1/hotels/${owner.hotelId}`,
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json<HotelResponse>().name, 'Seaview');
  });

  test('renames a hotel it does not own', async () => {
    const owner = await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/hotels/${owner.hotelId}`,
      headers: asAdmin(admin, { 'content-type': 'application/json' }),
      payload: { name: 'Renamed by the operator' },
    });

    const asOwner = await readOwnHotel(app, owner);

    assert.equal(response.statusCode, 200);
    assert.equal(asOwner.json<HotelResponse>().name, 'Renamed by the operator');
  });

  test('deletes a hotel, cascading its rooms and freeing its owner', async () => {
    const owner = await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'DELETE',
      url: `/v1/hotels/${owner.hotelId}`,
      headers: asAdmin(admin),
    });

    const remainingRooms = await app.db.select().from(rooms);
    const stillThere = await app.db.select().from(users);

    assert.equal(response.statusCode, 204);
    assert.equal(remainingRooms.length, 0, 'rooms MUST cascade');
    assert.equal(stillThere.length, 2, 'the owner and the admin MUST both survive');
  });

  test('404s for a hotel that does not exist', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/hotels/00000000-0000-4000-8000-000000000000',
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 404);
    assert.equal(response.json<ErrorResponse>().message, 'Hotel not found');
  });

  test('400s for an id that is not a uuid', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/hotels/not-a-uuid',
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 400);
  });

  // The only hotels route with no hotel in the path, so the only one still
  // needing an explicit role check.
  test('an ordinary account cannot list every hotel', async () => {
    const owner = await tenant('first@example.com', 'Seaview');

    const response = await app.inject({ url: '/v1/hotels', headers: { cookie: owner.cookie } });

    assert.equal(response.statusCode, 403);
  });

  test('an anonymous caller is refused with 401, not 403', async () => {
    const responses = await Promise.all([
      app.inject({ url: '/v1/hotels' }),
      app.inject({ url: '/v1/hotels/00000000-0000-4000-8000-000000000000' }),
    ]);

    assert.deepEqual(
      responses.map((response) => response.statusCode),
      [401, 401],
    );
  });

  const roomsUrl = (hotelId: string) => `/v1/hotels/${hotelId}/rooms`;

  test('lists the rooms of a hotel it does not own', async () => {
    const owner = await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: roomsUrl(owner.hotelId),
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 200);

    const body = response.json<RoomListResponse>();
    assert.deepEqual(
      body.items.map((room) => room.number),
      [101],
    );
    assert.equal(body.hasMore, false);
    assert.equal(body.nextCursor, null);
  });

  test('creates a room in a hotel it does not own', async () => {
    const owner = await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'POST',
      url: roomsUrl(owner.hotelId),
      headers: asAdmin(admin, { 'content-type': 'application/json' }),
      payload: { number: 202, beds: 1 },
    });

    const asOwner = await app.inject({
      url: '/v1/hotels/me/rooms',
      headers: { cookie: owner.cookie },
    });

    assert.equal(response.statusCode, 201);
    assert.deepEqual(
      asOwner.json<RoomListResponse>().items.map((room) => room.number),
      [101, 202],
      'the owner MUST see the room the operator added',
    );
  });

  test('reads, patches and deletes a room it does not own', async () => {
    const owner = await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);
    const listed = await app.inject({
      url: roomsUrl(owner.hotelId),
      headers: { cookie: admin.cookie },
    });
    const roomId = listed.json<RoomListResponse>().items[0]?.id ?? '';

    const read = await app.inject({
      url: `${roomsUrl(owner.hotelId)}/${roomId}`,
      headers: { cookie: admin.cookie },
    });
    const patched = await app.inject({
      method: 'PATCH',
      url: `${roomsUrl(owner.hotelId)}/${roomId}`,
      headers: asAdmin(admin, { 'content-type': 'application/json' }),
      payload: { beds: 6 },
    });
    const deleted = await app.inject({
      method: 'DELETE',
      url: `${roomsUrl(owner.hotelId)}/${roomId}`,
      headers: asAdmin(admin),
    });

    assert.equal(read.statusCode, 200);
    assert.equal(patched.statusCode, 200);
    assert.equal(patched.json<RoomResponse>().beds, 6);
    assert.equal(deleted.statusCode, 204);
  });

  // The room exists, but not in the hotel the path names. Answering 200 would
  // let the operator edit a room through the wrong hotel.
  test('a room that belongs to another hotel answers 404', async () => {
    const first = await tenant('first@example.com', 'Seaview');
    const second = await tenant('second@example.com', 'Hillside');
    const admin = await loginAsAdmin(app);

    const listed = await app.inject({
      url: roomsUrl(second.hotelId),
      headers: { cookie: admin.cookie },
    });
    const theirRoomId = listed.json<RoomListResponse>().items[0]?.id ?? '';

    const response = await app.inject({
      url: `${roomsUrl(first.hotelId)}/${theirRoomId}`,
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 404);
  });

  test('rooms of a hotel that does not exist answer 404', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: roomsUrl('00000000-0000-4000-8000-000000000000'),
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 404);
  });

  // Reaching their own hotel by id is now legitimate -- it is the same tree.
  // What must not work is naming someone else's, and that is 404 rather than
  // the 403 the separate admin surface used to give.
  test('an ordinary account reaching another hotel rooms is refused', async () => {
    const mine = await tenant('first@example.com', 'Seaview');
    const theirs = await tenant('second@example.com', 'Hillside');

    const own = await app.inject({
      url: roomsUrl(mine.hotelId),
      headers: { cookie: mine.cookie },
    });
    const foreign = await app.inject({
      url: roomsUrl(theirs.hotelId),
      headers: { cookie: mine.cookie },
    });

    assert.equal(own.statusCode, 200, 'a tenant MAY name their own hotel');
    assert.equal(foreign.statusCode, 404, 'and MUST NOT name another');
  });

  test('an admin mutation still needs a csrf token', async () => {
    const owner = await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'DELETE',
      url: `/v1/hotels/${owner.hotelId}`,
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 403);
  });
});
