/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { Type } from 'typebox';
import type { AppInstance } from '@api/app.js';
import { resetState, startTestApp } from '@tests/helpers.js';
import { hotelResponseSchema, toHotelResponse } from '@api/routes/hotels/hotels.schema.js';
import { roomResponseSchema, toRoomResponse } from '@api/routes/rooms/rooms.schema.js';
import type { ErrorResponse } from '@tests/types.js';

// Both compiler settings fail open: the route keeps answering and quietly stops
// enforcing, so nothing but these probes would notice one change.
describe('app schema configuration', () => {
  let app: AppInstance;

  before(async () => {
    app = await startTestApp();

    // One instance serves both parts, and picks its ajv by httpPart.
    app.post(
      '/__body',
      {
        schema: { body: Type.Object({ number: Type.Integer() }, { additionalProperties: false }) },
      },
      async () => ({ ok: true }),
    );

    app.get(
      '/__query',
      {
        schema: {
          querystring: Type.Object({ n: Type.Integer() }, { additionalProperties: false }),
        },
      },
      async (request) => request.query as Record<string, unknown>,
    );

    // Spread into each row, so it travels exactly as a real new column would.
    const addedLater = { internalNote: 'not for the wire' };
    const now = new Date();
    const hotelRow = {
      ...addedLater,
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Seaview',
      createdAt: now,
      updatedAt: now,
    };
    const roomRow = {
      ...addedLater,
      id: '00000000-0000-4000-8000-000000000002',
      hotelId: hotelRow.id,
      number: 101,
      beds: 2,
      createdAt: now,
      updatedAt: now,
    };

    // Excess-property checking does not apply to a spread, so the serializer is
    // the only thing between a new column and the wire.
    const hotelProbe = { schema: { response: { 200: hotelResponseSchema } } };
    const roomProbe = { schema: { response: { 200: roomResponseSchema } } };

    app.get('/__serializes-hotel', hotelProbe, async () => toHotelResponse(hotelRow));
    app.get('/__serializes-room', roomProbe, async () => toRoomResponse(roomRow));
  });

  beforeEach(async () => {
    await resetState(app);
  });

  after(async () => {
    await app.close();
  });

  // Fastify defaults removeAdditional to true, under which an unknown key is
  // stripped and the route answers 200. Every strict schema needs the rejection.
  test('an unknown body key is refused, not quietly stripped', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/__body',
      headers: { 'content-type': 'application/json' },
      payload: { number: 1, role: 'admin' },
    });

    assert.equal(response.statusCode, 400);
    assert.equal(response.json<ErrorResponse>().code, 'FST_ERR_VALIDATION');
  });

  // A JSON body already carries real types, and the compilers coerce by default:
  // coercing one would store `{"name": 42}` as the hotel name "42".
  test('a json body is not type-coerced', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/__body',
      headers: { 'content-type': 'application/json' },
      payload: { number: '1' },
    });

    assert.equal(response.statusCode, 400);
    assert.equal(response.json<ErrorResponse>().code, 'FST_ERR_VALIDATION');
  });

  test('the query string is still coerced, because it can only carry text', async () => {
    const response = await app.inject({ url: '/__query?n=1' });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { n: 1 }, 'MUST arrive as a number, not the string "1"');
  });

  // Fastify parses a repeated key into an array, which no scalar schema accepts,
  // so the ambiguity is refused rather than resolved by taking one of them.
  test('a duplicated query parameter is refused', async () => {
    const response = await app.inject({ url: '/__query?n=1&n=2' });

    assert.equal(response.statusCode, 400);
  });

  // The passwordHash assertions elsewhere do not cover this: those responses are
  // built field by field. These two are the mappers that spread a whole row.
  test('a field the response schema does not declare is dropped', async () => {
    const hotel = await app.inject({ url: '/__serializes-hotel' });
    const room = await app.inject({ url: '/__serializes-room' });

    assert.equal(hotel.statusCode, 200);
    assert.equal(room.statusCode, 200);
    assert.ok(!hotel.payload.includes('internalNote'), 'a hotel column MUST NOT leak');
    assert.ok(!room.payload.includes('internalNote'), 'a room column MUST NOT leak');

    // The declared fields still arrive, so the assertions above cannot pass by the
    // response being empty.
    assert.equal(hotel.json<{ name: string }>().name, 'Seaview');
    assert.equal(room.json<{ number: number }>().number, 101);
  });
});
