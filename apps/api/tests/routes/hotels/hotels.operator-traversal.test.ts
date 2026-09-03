/* oxlint-disable typescript/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { AppInstance } from '@api/app.js';
import { users } from '@api/db/schema/index.js';
import {
  authHeaders,
  createHotel,
  jsonHeaders,
  loginAs,
  loginAsAdmin,
  readOwnHotel,
  resetState,
  startTestApp,
} from '@tests/helpers.js';
import type { ErrorResponse, HotelListResponse, HotelResponse } from '@tests/types.js';

// There is no separate admin surface, so a resource added to the hotels tree
// SHOULD gain its operator cases here rather than in a new file.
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

  // An ordinary account that owns a hotel.
  const tenant = async (email: string, name: string) => {
    const auth = await loginAs(app, email);
    const hotel = await createHotel(app, auth, name);

    return { ...auth, hotelId: hotel.id };
  };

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

  // A payload in a tenant's hotel name runs with an admin session on the operator's
  // screen. The API delivers it unaltered; encoding is the renderer's job.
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

  // Proven here rather than assumed from the generic cursor suite: the hotel
  // listing's pagination is its own query.
  test('pages the hotel listing with a cursor, seeing each hotel once', async () => {
    await tenant('first@example.com', 'Seaview');
    await tenant('second@example.com', 'Hillside');
    await tenant('third@example.com', 'Lakeside');
    const admin = await loginAsAdmin(app);

    const seen: string[] = [];
    // oxlint-disable-next-line typescript/no-restricted-types -- the wire carries JSON null on the last page
    let cursor: string | null = '';

    for (let page = 0; page < 5 && cursor !== null; page++) {
      const query: string = cursor === '' ? '' : `&cursor=${encodeURIComponent(cursor)}`;
      // oxlint-disable-next-line no-await-in-loop -- paging is sequential by definition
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

  // The listing is what the admin table renders, so every row MUST carry the
  // owner it displays.
  test('every listed hotel embeds its owner', async () => {
    const owner = await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({ url: '/v1/hotels', headers: { cookie: admin.cookie } });
    const listed = response.json<HotelListResponse>().items[0];

    assert.deepEqual(
      { id: listed?.owner.id, email: listed?.owner.email, role: listed?.owner.role },
      { id: owner.userId, email: 'first@example.com', role: 'user' },
    );
    assert.ok(!response.payload.includes('ownerId'), 'the listing MUST NOT carry a bare ownerId');
  });

  // A reassignment changes the owner the response embeds, so the answer MUST be
  // read back rather than assembled from the row that was written.
  test('reassigning a hotel answers with the new owner embedded', async () => {
    const first = await tenant('first@example.com', 'Seaview');
    const second = await loginAs(app, 'second@example.com');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/hotels/${first.hotelId}`,
      headers: jsonHeaders(admin),
      payload: { name: 'Seaview', ownerId: second.userId },
    });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(
      {
        id: response.json<HotelResponse>().owner.id,
        email: response.json<HotelResponse>().owner.email,
      },
      { id: second.userId, email: 'second@example.com' },
    );
  });

  test('renames a hotel it does not own', async () => {
    const owner = await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/hotels/${owner.hotelId}`,
      headers: jsonHeaders(admin),
      payload: { name: 'Renamed by the operator' },
    });

    const asOwner = await readOwnHotel(app, owner);

    assert.equal(response.statusCode, 200);
    assert.equal(asOwner.json<HotelResponse>().name, 'Renamed by the operator');
  });

  test('deletes a hotel, freeing its owner', async () => {
    const owner = await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'DELETE',
      url: `/v1/hotels/${owner.hotelId}`,
      headers: authHeaders(admin),
    });

    const stillThere = await app.db.select().from(users);

    assert.equal(response.statusCode, 204);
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
