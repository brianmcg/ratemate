/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { AppInstance } from '@api/app.js';
import { resetState, startTestApp } from '@api/test/helpers.js';
import type {
  ErrorResponse,
  HotelResponse,
  RoomListResponse,
  RoomResponse,
} from '@api/test/types.js';

describe('rooms routes', () => {
  let app: AppInstance;
  let hotel: HotelResponse;

  before(async () => {
    app = await startTestApp();
  });

  const createHotel = async (name: string) => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/hotels',
      headers: { 'content-type': 'application/json' },
      payload: { name },
    });
    assert.equal(response.statusCode, 201);
    return response.json<HotelResponse>();
  };

  beforeEach(async () => {
    await resetState(app);
    // Every room needs a hotel: the foreign key is NOT NULL.
    hotel = await createHotel('Seaview');
  });

  after(async () => {
    await app.close();
  });

  const post = async (payload: Record<string, unknown>) =>
    app.inject({
      method: 'POST',
      url: '/v1/rooms',
      headers: { 'content-type': 'application/json' },
      payload,
    });

  const createRoom = async (payload: Record<string, unknown>) => {
    const response = await post({ hotelId: hotel.id, ...payload });
    assert.equal(response.statusCode, 201);
    return response.json<RoomResponse>();
  };

  test('creates a room and returns 201 with the stored row', async () => {
    const response = await post({ hotelId: hotel.id, number: 101, beds: 2 });

    assert.equal(response.statusCode, 201);

    const body = response.json<RoomResponse>();
    assert.equal(body.hotelId, hotel.id);
    assert.equal(body.number, 101);
    assert.equal(body.beds, 2);
    assert.match(body.id, /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/v);
    // ISO strings, not the Date objects drizzle returns.
    assert.equal(typeof body.createdAt, 'string');
    assert.equal(new Date(body.createdAt).toISOString(), body.createdAt);
  });

  test('rejects a room with no hotel', async () => {
    const response = await post({ number: 101, beds: 2 });

    assert.equal(response.statusCode, 400);
  });

  // Enforced by the foreign key, not a prior select: a read-then-write races a
  // concurrent delete of the hotel.
  test('404s for a hotel that does not exist', async () => {
    const response = await post({
      hotelId: '00000000-0000-4000-8000-000000000000',
      number: 101,
      beds: 2,
    });

    assert.equal(response.statusCode, 404);
    assert.equal(response.json<ErrorResponse>().message, 'Hotel not found');
  });

  test('rejects an unknown field, because the body schema is strict', async () => {
    const response = await post({ hotelId: hotel.id, number: 1, beds: 1, sneaky: true });

    assert.equal(response.statusCode, 400);
  });

  test('rejects a non-positive bed count', async () => {
    const zero = await post({ hotelId: hotel.id, number: 1, beds: 0 });
    const negative = await post({ hotelId: hotel.id, number: 1, beds: -1 });

    assert.equal(zero.statusCode, 400);
    assert.equal(negative.statusCode, 400);
  });

  test('reads a room back by id', async () => {
    const created = await createRoom({ number: 202, beds: 1 });

    const response = await app.inject({ method: 'GET', url: `/v1/rooms/${created.id}` });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json<RoomResponse>().number, 202);
  });

  test('404s for an id that does not exist', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/v1/rooms/00000000-0000-4000-8000-000000000000',
    });

    assert.equal(response.statusCode, 404);
    assert.equal(response.json<ErrorResponse>().message, 'Room not found');
  });

  test('400s for an id that is not a uuid', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/rooms/not-a-uuid' });

    assert.equal(response.statusCode, 400);
  });

  test('patches a single field and leaves the rest alone', async () => {
    const created = await createRoom({ number: 303, beds: 2 });

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/rooms/${created.id}`,
      headers: { 'content-type': 'application/json' },
      payload: { beds: 4 },
    });

    assert.equal(response.statusCode, 200);

    const body = response.json<RoomResponse>();
    assert.equal(body.beds, 4);
    assert.equal(body.number, 303, 'number should be untouched');
    assert.equal(body.hotelId, hotel.id, 'hotel should be untouched');
    // $onUpdate() moves updatedAt past createdAt.
    assert.ok(new Date(body.updatedAt) >= new Date(body.createdAt));
  });

  test('moves a room to another hotel', async () => {
    const created = await createRoom({ number: 101, beds: 2 });
    const other = await createHotel('Hillside');

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/rooms/${created.id}`,
      headers: { 'content-type': 'application/json' },
      payload: { hotelId: other.id },
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json<RoomResponse>().hotelId, other.id);
  });

  test('rejects an empty patch body', async () => {
    const created = await createRoom({ number: 404, beds: 1 });

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/rooms/${created.id}`,
      headers: { 'content-type': 'application/json' },
      payload: {},
    });

    assert.equal(response.statusCode, 400);
  });

  test('deletes a room, and the row is really gone', async () => {
    const created = await createRoom({ number: 505, beds: 1 });

    const deleted = await app.inject({ method: 'DELETE', url: `/v1/rooms/${created.id}` });
    const readBack = await app.inject({ method: 'GET', url: `/v1/rooms/${created.id}` });
    const deletedAgain = await app.inject({ method: 'DELETE', url: `/v1/rooms/${created.id}` });

    assert.equal(deleted.statusCode, 204);
    assert.equal(readBack.statusCode, 404);
    assert.equal(deletedAgain.statusCode, 404);
  });

  test('lists rooms oldest first, and paginates', async () => {
    await createRoom({ number: 1, beds: 1 });
    await createRoom({ number: 2, beds: 1 });
    await createRoom({ number: 3, beds: 1 });

    const all = await app.inject({ method: 'GET', url: '/v1/rooms' });
    assert.equal(all.statusCode, 200);
    assert.deepEqual(
      all.json<RoomListResponse>().items.map((room) => room.number),
      [1, 2, 3],
    );

    const page = await app.inject({ method: 'GET', url: '/v1/rooms?limit=2&offset=1' });
    assert.deepEqual(
      page.json<RoomListResponse>().items.map((room) => room.number),
      [2, 3],
    );
  });

  test('lists only one hotel rooms when filtered, and totals that set', async () => {
    const other = await createHotel('Hillside');
    await createRoom({ number: 1, beds: 1 });
    await createRoom({ number: 2, beds: 1 });
    await post({ hotelId: other.id, number: 1, beds: 1 });

    const response = await app.inject({ url: `/v1/rooms?hotelId=${hotel.id}` });
    const body = response.json<RoomListResponse>();

    assert.equal(response.statusCode, 200);
    assert.deepEqual(
      body.items.map((room) => room.number),
      [1, 2],
    );
    // The total counts the filtered set, not every room.
    assert.equal(body.total, 2);
  });

  test('a filter on a hotel with no rooms lists empty, not everything', async () => {
    await createRoom({ number: 1, beds: 1 });
    const other = await createHotel('Hillside');

    const response = await app.inject({ url: `/v1/rooms?hotelId=${other.id}` });

    assert.deepEqual(response.json<RoomListResponse>(), { items: [], total: 0 });
  });

  // A caller on page two cannot otherwise know a page three exists.
  test('the total counts every row, not just the page returned', async () => {
    await createRoom({ number: 1, beds: 1 });
    await createRoom({ number: 2, beds: 1 });
    await createRoom({ number: 3, beds: 1 });

    const page = await app.inject({ method: 'GET', url: '/v1/rooms?limit=1&offset=0' });
    const body = page.json<RoomListResponse>();

    assert.equal(body.items.length, 1);
    assert.equal(body.total, 3);
  });

  test('an empty collection lists as an empty page with a zero total', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/rooms' });

    assert.deepEqual(response.json<RoomListResponse>(), { items: [], total: 0 });
  });

  // A unique index, not a read-then-write: two concurrent creates cannot both
  // pass a check and then insert.
  test('rejects a duplicate room number in the same hotel with 409, not 500', async () => {
    await createRoom({ number: 101, beds: 2 });

    const duplicate = await post({ hotelId: hotel.id, number: 101, beds: 4 });

    assert.equal(duplicate.statusCode, 409);
    assert.match(duplicate.json<ErrorResponse>().message, /101/v);
  });

  // The unique index is scoped to the hotel.
  test('lets two hotels each have a room 101', async () => {
    await createRoom({ number: 101, beds: 2 });
    const other = await createHotel('Hillside');

    const response = await post({ hotelId: other.id, number: 101, beds: 2 });

    assert.equal(response.statusCode, 201);
  });

  test('rejects a patch onto a number another room in the hotel already has', async () => {
    await createRoom({ number: 201, beds: 1 });
    const second = await createRoom({ number: 202, beds: 1 });

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/rooms/${second.id}`,
      headers: { 'content-type': 'application/json' },
      payload: { number: 201 },
    });

    assert.equal(response.statusCode, 409);
  });

  // The patch carries no number, so the conflict is still reported as one.
  test('rejects a move into a hotel that already has that room number', async () => {
    const room = await createRoom({ number: 101, beds: 1 });
    const other = await createHotel('Hillside');
    await post({ hotelId: other.id, number: 101, beds: 1 });

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/rooms/${room.id}`,
      headers: { 'content-type': 'application/json' },
      payload: { hotelId: other.id },
    });

    assert.equal(response.statusCode, 409);
  });

  test('a room keeps its own number on an unrelated patch', async () => {
    const created = await createRoom({ number: 301, beds: 1 });

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/rooms/${created.id}`,
      headers: { 'content-type': 'application/json' },
      payload: { beds: 3 },
    });

    assert.equal(response.statusCode, 200, 'patching itself must not trip the unique index');
    assert.equal(response.json<RoomResponse>().number, 301);
  });

  test('rejects a limit outside the allowed range', async () => {
    const tooSmall = await app.inject({ url: '/v1/rooms?limit=0' });
    const tooLarge = await app.inject({ url: '/v1/rooms?limit=101' });

    assert.equal(tooSmall.statusCode, 400);
    assert.equal(tooLarge.statusCode, 400);
  });
});
