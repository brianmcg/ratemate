/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { AppInstance } from '@api/app.js';
import { resetState, startTestApp } from '@api/test/helpers.js';
import type {
  ErrorResponse,
  HotelListResponse,
  HotelResponse,
  RoomResponse,
} from '@api/test/types.js';

describe('hotels routes', () => {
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

  const post = async (payload: Record<string, unknown>) =>
    app.inject({
      method: 'POST',
      url: '/v1/hotels',
      headers: { 'content-type': 'application/json' },
      payload,
    });

  const createHotel = async (payload: Record<string, unknown>) => {
    const response = await post(payload);
    assert.equal(response.statusCode, 201);
    return response.json<HotelResponse>();
  };

  const createRoom = async (payload: Record<string, unknown>) => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/rooms',
      headers: { 'content-type': 'application/json' },
      payload,
    });
    assert.equal(response.statusCode, 201);
    return response.json<RoomResponse>();
  };

  test('creates a hotel and returns 201 with the stored row', async () => {
    const response = await post({ name: 'The Grand' });

    assert.equal(response.statusCode, 201);

    const body = response.json<HotelResponse>();
    assert.equal(body.name, 'The Grand');
    assert.match(body.id, /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/v);
    // ISO strings, not the Date objects drizzle returns.
    assert.equal(typeof body.createdAt, 'string');
    assert.equal(new Date(body.createdAt).toISOString(), body.createdAt);
  });

  test('rejects an unknown field, because the body schema is strict', async () => {
    const response = await post({ name: 'The Grand', stars: 5 });

    assert.equal(response.statusCode, 400);
  });

  test('rejects an empty or whitespace-only name', async () => {
    const empty = await post({ name: '' });
    const blank = await post({ name: ' ' });

    assert.equal(empty.statusCode, 400);
    assert.equal(blank.statusCode, 400);
  });

  test('reads a hotel back by id', async () => {
    const created = await createHotel({ name: 'Seaview' });

    const response = await app.inject({ method: 'GET', url: `/v1/hotels/${created.id}` });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json<HotelResponse>().name, 'Seaview');
  });

  test('404s for an id that does not exist', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/v1/hotels/00000000-0000-4000-8000-000000000000',
    });

    assert.equal(response.statusCode, 404);
    assert.equal(response.json<ErrorResponse>().message, 'Hotel not found');
  });

  test('400s for an id that is not a uuid', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/hotels/not-a-uuid' });

    assert.equal(response.statusCode, 400);
  });

  test('patches the name', async () => {
    const created = await createHotel({ name: 'Old Name' });

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/hotels/${created.id}`,
      headers: { 'content-type': 'application/json' },
      payload: { name: 'New Name' },
    });

    assert.equal(response.statusCode, 200);

    const body = response.json<HotelResponse>();
    assert.equal(body.name, 'New Name');
    // $onUpdate() moves updatedAt past createdAt.
    assert.ok(new Date(body.updatedAt) >= new Date(body.createdAt));
  });

  test('rejects an empty patch body', async () => {
    const created = await createHotel({ name: 'Seaview' });

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/hotels/${created.id}`,
      headers: { 'content-type': 'application/json' },
      payload: {},
    });

    assert.equal(response.statusCode, 400);
  });

  test('deletes an empty hotel, and the row is really gone', async () => {
    const created = await createHotel({ name: 'Seaview' });

    const deleted = await app.inject({ method: 'DELETE', url: `/v1/hotels/${created.id}` });
    const readBack = await app.inject({ method: 'GET', url: `/v1/hotels/${created.id}` });
    const deletedAgain = await app.inject({ method: 'DELETE', url: `/v1/hotels/${created.id}` });

    assert.equal(deleted.statusCode, 204);
    assert.equal(readBack.statusCode, 404);
    assert.equal(deletedAgain.statusCode, 404);
  });

  // ON DELETE CASCADE, so the rooms go with it. One statement, irreversible.
  test('deletes a hotel that still has rooms, and takes the rooms with it', async () => {
    const hotel = await createHotel({ name: 'Seaview' });
    const room = await createRoom({ hotelId: hotel.id, number: 101, beds: 2 });

    const response = await app.inject({ method: 'DELETE', url: `/v1/hotels/${hotel.id}` });

    assert.equal(response.statusCode, 204);

    const gone = await app.inject({ method: 'GET', url: `/v1/rooms/${room.id}` });
    assert.equal(gone.statusCode, 404, 'the room MUST be deleted with its hotel');
  });

  // Cascading MUST NOT reach past the hotel that was deleted.
  test('leaves another hotel rooms alone', async () => {
    const doomed = await createHotel({ name: 'Seaview' });
    const spared = await createHotel({ name: 'Hillside' });
    await createRoom({ hotelId: doomed.id, number: 101, beds: 2 });
    const survivor = await createRoom({ hotelId: spared.id, number: 101, beds: 2 });

    const deleted = await app.inject({ method: 'DELETE', url: `/v1/hotels/${doomed.id}` });
    assert.equal(deleted.statusCode, 204, 'the delete MUST succeed, or this proves nothing');

    const response = await app.inject({ method: 'GET', url: `/v1/rooms/${survivor.id}` });
    assert.equal(response.statusCode, 200);
  });

  test('lists hotels oldest first, and paginates', async () => {
    await createHotel({ name: 'First' });
    await createHotel({ name: 'Second' });
    await createHotel({ name: 'Third' });

    const all = await app.inject({ method: 'GET', url: '/v1/hotels' });
    assert.equal(all.statusCode, 200);
    assert.deepEqual(
      all.json<HotelListResponse>().items.map((hotel) => hotel.name),
      ['First', 'Second', 'Third'],
    );

    const page = await app.inject({ method: 'GET', url: '/v1/hotels?limit=2&offset=1' });
    assert.deepEqual(
      page.json<HotelListResponse>().items.map((hotel) => hotel.name),
      ['Second', 'Third'],
    );
  });

  // A caller on page two cannot otherwise know a page three exists.
  test('the total counts every row, not just the page returned', async () => {
    await createHotel({ name: 'First' });
    await createHotel({ name: 'Second' });
    await createHotel({ name: 'Third' });

    const page = await app.inject({ method: 'GET', url: '/v1/hotels?limit=1&offset=0' });
    const body = page.json<HotelListResponse>();

    assert.equal(body.items.length, 1);
    assert.equal(body.total, 3);
  });

  test('an empty collection lists as an empty page with a zero total', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/hotels' });

    assert.deepEqual(response.json<HotelListResponse>(), { items: [], total: 0 });
  });

  test('rejects a limit outside the allowed range', async () => {
    const tooSmall = await app.inject({ url: '/v1/hotels?limit=0' });
    const tooLarge = await app.inject({ url: '/v1/hotels?limit=101' });

    assert.equal(tooSmall.statusCode, 400);
    assert.equal(tooLarge.statusCode, 400);
  });
});
