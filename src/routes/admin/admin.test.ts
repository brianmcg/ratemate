/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { AppInstance } from '@api/app.js';
import { rooms, users } from '@api/db/schema/index.js';
import { loginAs, loginAsAdmin, resetState, startTestApp } from '@api/test/helpers.js';
import type { ErrorResponse, HotelListResponse, HotelResponse } from '@api/test/types.js';

type Auth = { cookie: string; csrfToken: string };

describe('admin routes', () => {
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
    const created = await app.inject({
      method: 'POST',
      url: '/v1/hotel',
      headers: {
        cookie: auth.cookie,
        'x-csrf-token': auth.csrfToken,
        'content-type': 'application/json',
      },
      payload: { name },
    });
    assert.equal(created.statusCode, 201);

    const room = await app.inject({
      method: 'POST',
      url: '/v1/rooms',
      headers: {
        cookie: auth.cookie,
        'x-csrf-token': auth.csrfToken,
        'content-type': 'application/json',
      },
      payload: { number: 101, beds: 2 },
    });
    assert.equal(room.statusCode, 201);

    return { ...auth, hotelId: created.json<HotelResponse>().id };
  };

  const asAdmin = (auth: Auth, extra: Record<string, string> = {}) => ({
    cookie: auth.cookie,
    'x-csrf-token': auth.csrfToken,
    ...extra,
  });

  test('lists every hotel, across owners', async () => {
    const first = await tenant('first@example.com', 'Seaview');
    const second = await tenant('second@example.com', 'Hillside');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/admin/hotels',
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

  test('the listing paginates', async () => {
    await tenant('first@example.com', 'Seaview');
    await tenant('second@example.com', 'Hillside');
    await tenant('third@example.com', 'Lakeside');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/admin/hotels?limit=1&offset=0',
      headers: { cookie: admin.cookie },
    });
    const body = response.json<HotelListResponse>();

    assert.equal(body.items.length, 1);
    assert.equal(body.total, 3, 'the total counts every hotel, not the page');
  });

  test('reads any hotel by id', async () => {
    const owner = await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: `/v1/admin/hotels/${owner.hotelId}`,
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
      url: `/v1/admin/hotels/${owner.hotelId}`,
      headers: asAdmin(admin, { 'content-type': 'application/json' }),
      payload: { name: 'Renamed by the operator' },
    });

    const asOwner = await app.inject({ url: '/v1/hotel', headers: { cookie: owner.cookie } });

    assert.equal(response.statusCode, 200);
    assert.equal(asOwner.json<HotelResponse>().name, 'Renamed by the operator');
  });

  test('deletes a hotel, cascading its rooms and freeing its owner', async () => {
    const owner = await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'DELETE',
      url: `/v1/admin/hotels/${owner.hotelId}`,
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
      url: '/v1/admin/hotels/00000000-0000-4000-8000-000000000000',
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 404);
    assert.equal(response.json<ErrorResponse>().message, 'Hotel not found');
  });

  test('400s for an id that is not a uuid', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/admin/hotels/not-a-uuid',
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 400);
  });

  // An admin-created hotel would have no owner, a state nothing else produces.
  test('there is no route to create a hotel', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'POST',
      url: '/v1/admin/hotels',
      headers: asAdmin(admin, { 'content-type': 'application/json' }),
      payload: { name: 'Ownerless' },
    });

    assert.equal(response.statusCode, 404);
  });

  // One hook on the plugin covers every route, so this covers the whole surface.
  test('an ordinary account is refused on every admin route', async () => {
    const owner = await tenant('first@example.com', 'Seaview');

    const responses = await Promise.all([
      app.inject({ url: '/v1/admin/hotels', headers: { cookie: owner.cookie } }),
      app.inject({ url: `/v1/admin/hotels/${owner.hotelId}`, headers: { cookie: owner.cookie } }),
      app.inject({
        method: 'PATCH',
        url: `/v1/admin/hotels/${owner.hotelId}`,
        headers: asAdmin(owner, { 'content-type': 'application/json' }),
        payload: { name: 'Nope' },
      }),
      app.inject({
        method: 'DELETE',
        url: `/v1/admin/hotels/${owner.hotelId}`,
        headers: asAdmin(owner),
      }),
    ]);

    assert.deepEqual(
      responses.map((response) => response.statusCode),
      [403, 403, 403, 403],
    );
  });

  test('an anonymous caller is refused with 401, not 403', async () => {
    const responses = await Promise.all([
      app.inject({ url: '/v1/admin/hotels' }),
      app.inject({ url: '/v1/admin/hotels/00000000-0000-4000-8000-000000000000' }),
    ]);

    assert.deepEqual(
      responses.map((response) => response.statusCode),
      [401, 401],
    );
  });

  test('an admin mutation still needs a csrf token', async () => {
    const owner = await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'DELETE',
      url: `/v1/admin/hotels/${owner.hotelId}`,
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 403);
  });
});
