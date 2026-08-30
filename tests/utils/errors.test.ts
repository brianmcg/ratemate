/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { Type } from 'typebox';
import type { AppInstance } from '@api/app.js';
import { resetState, startTestApp } from '@tests/helpers.js';
import { hotelResponseSchema, toHotelResponse } from '@api/routes/hotels/hotels.schema.js';
import { roomResponseSchema, toRoomResponse } from '@api/routes/rooms/rooms.schema.js';
import { RoomNotFound } from '@api/utils/index.js';
import type { ErrorResponse } from '@tests/types.js';

describe('error contract', () => {
  let app: AppInstance;

  before(async () => {
    app = await startTestApp();

    // The only way to reach the 5xx branch without breaking a dependency.
    app.get('/__throws', async () => {
      throw new Error('connection string postgres://user:hunter2@db:5432 exploded');
    });

    // Anonymous probes, so this suite asserts the error shape rather than an
    // application route's authorisation.
    app.get('/__missing', async () => {
      throw new RoomNotFound();
    });

    // Registered on the root instance, so this is the only probe that proves
    // the root compiles JSON Schema at all.
    app.post(
      '/__validates',
      {
        schema: {
          body: Type.Object({ number: Type.Integer() }, { additionalProperties: false }),
        },
      },
      async () => ({ ok: true }),
    );

    // A query string can only carry text, so it MUST be coerced. The body probe
    // above MUST NOT be. Both are served by one instance, through the schema
    // controller in buildApp.
    app.get(
      '/__query',
      {
        schema: {
          querystring: Type.Object({ n: Type.Integer() }, { additionalProperties: false }),
        },
      },
      async (request) => request.query as Record<string, unknown>,
    );

    // A column this API never meant to publish. Spread into each row, so it
    // travels exactly as a real new column would.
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

    // The mappers spread a whole row, so a column added to a table reaches
    // their return value. TypeScript does not stop it: excess-property
    // checking does not apply to a spread, and neither mapper's declared
    // return type mentions the field. The serializer is the only thing between
    // a new column and the wire, so these use the real response schemas.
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

  const keysOf = (body: ErrorResponse) => Object.keys(body).toSorted();
  const expected = ['code', 'error', 'message', 'requestId', 'statusCode'];

  test('a thrown error, a bad body, and an unrouted url share one shape', async () => {
    const responses = await Promise.all([
      app.inject({ url: '/__missing' }),
      app.inject({
        method: 'POST',
        url: '/__validates',
        headers: { 'content-type': 'application/json' },
        payload: { number: 'not a number' },
      }),
      app.inject({ url: '/v1/nope' }),
      app.inject({ url: '/__throws' }),
    ]);

    assert.deepEqual(
      responses.map((response) => keysOf(response.json<ErrorResponse>())),
      [expected, expected, expected, expected],
    );

    assert.deepEqual(
      responses.map((response) => response.statusCode),
      [404, 400, 404, 500],
    );
  });

  // Prose is not an identifier. A client MUST be able to tell one 409 from
  // another without matching on a sentence that may be reworded.
  test('a deliberate error carries its own machine-readable code', async () => {
    const response = await app.inject({ url: '/__missing' });

    assert.equal(response.json<ErrorResponse>().code, 'ERR_ROOM_NOT_FOUND');
  });

  // Fastify sets this one, and the handler used to discard it.
  test('a validation failure carries fastify own code', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/__validates',
      headers: { 'content-type': 'application/json' },
      payload: { number: 'not a number' },
    });

    assert.equal(response.json<ErrorResponse>().code, 'FST_ERR_VALIDATION');
  });

  // Fastify defaults ajv to removeAdditional: true, under which an unknown key
  // is STRIPPED and the route answers 200. Every strict schema in this codebase
  // depends on the rejection instead, and that failure is silent: the route
  // keeps working and merely stops enforcing. buildApp sets it to false.
  test('an unknown body key is refused, not quietly stripped', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/__validates',
      headers: { 'content-type': 'application/json' },
      payload: { number: 1, role: 'admin' },
    });

    assert.equal(response.statusCode, 400);
    assert.equal(response.json<ErrorResponse>().code, 'FST_ERR_VALIDATION');
  });

  // The key is the caller's, so echoing it puts attacker-chosen text in an
  // error a frontend may render. ajv names the rule, not the key.
  test('a rejected key is not echoed back to the caller', async () => {
    const hostileKey = '<img src=x onerror=alert(1)>';
    const response = await app.inject({
      method: 'POST',
      url: '/__validates',
      headers: { 'content-type': 'application/json' },
      payload: { number: 1, [hostileKey]: 'y' },
    });

    assert.equal(response.statusCode, 400);
    assert.doesNotMatch(response.payload, /<img|onerror/v);
  });

  // Regression: ajv coerces by default, and Fastify applies one config to every
  // part of a request. A JSON body already carries real types, so coercing one
  // rewrites what the caller sent -- `{"name": 42}` became the hotel name "42",
  // and `{"number": true}` became room number 1. buildValidator turns coercion
  // off for the body only.
  test('a json body is not type-coerced', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/__validates',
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

  // Parameter pollution. Fastify parses a repeated key into an array, which no
  // scalar schema accepts, so the ambiguity is refused rather than resolved by
  // silently taking the first or the last.
  test('a duplicated query parameter is refused', async () => {
    const response = await app.inject({ url: '/__query?n=1&n=2' });

    assert.equal(response.statusCode, 400);
  });

  // ADR-0002 rests on this: `fast-json-stringify` writes only what the schema
  // declares, so a column added to `hotels` or `rooms` cannot leak by being
  // forgotten. The passwordHash assertions elsewhere do not cover it -- those
  // responses are built field by field, and would pass with the drop gone.
  // These two are the mappers that spread a row.
  test('a field the response schema does not declare is dropped', async () => {
    const hotel = await app.inject({ url: '/__serializes-hotel' });
    const room = await app.inject({ url: '/__serializes-room' });

    assert.equal(hotel.statusCode, 200);
    assert.equal(room.statusCode, 200);
    assert.ok(!hotel.payload.includes('internalNote'), 'a hotel column MUST NOT leak');
    assert.ok(!room.payload.includes('internalNote'), 'a room column MUST NOT leak');

    // The declared fields still arrive, so the assertions above cannot pass by
    // the response being empty.
    assert.equal(hotel.json<{ name: string }>().name, 'Seaview');
    assert.equal(room.json<{ number: number }>().number, 101);
  });

  test('an unrouted url carries a code too', async () => {
    const response = await app.inject({ url: '/v1/nope' });

    assert.equal(response.json<ErrorResponse>().code, 'ERR_ROUTE_NOT_FOUND');
  });

  // A 5xx MUST NOT disclose the underlying failure, and a driver's own code is
  // part of that failure.
  test('a 5xx reports a generic code, not the one it was thrown with', async () => {
    const response = await app.inject({ url: '/__throws' });

    const body = response.json<ErrorResponse>();
    assert.equal(body.code, 'ERR_INTERNAL');
    assert.doesNotMatch(response.payload, /hunter2|postgres:\/\//v);
  });

  test('a 4xx keeps its message, because it describes what the caller sent', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/__validates',
      headers: { 'content-type': 'application/json' },
      payload: { number: 'not a number' },
    });

    const body = response.json<ErrorResponse>();

    assert.equal(response.statusCode, 400);
    assert.equal(body.error, 'Bad Request');
    assert.match(body.message, /number/v);
  });

  // Regression: the default handler returned error.message, which for a driver
  // failure is the failing SQL.
  test('a 5xx leaks nothing from the thrown error', async () => {
    const response = await app.inject({ url: '/__throws' });
    const body = response.json<ErrorResponse>();

    assert.equal(response.statusCode, 500);
    assert.equal(body.error, 'Internal Server Error');
    assert.equal(body.message, 'Internal Server Error');

    const serialised = JSON.stringify(body);
    const secrets = ['hunter2', 'postgres://', 'exploded', 'db:5432'];
    const leaked = secrets.filter((secret) => serialised.includes(secret));

    assert.deepEqual(leaked, [], 'the thrown error must not reach the caller');
  });

  test('every error carries the request id that the logs record', async () => {
    const response = await app.inject({ url: '/v1/nope' });

    assert.match(response.json<ErrorResponse>().requestId, /^req-/v);
  });

  test('an unrouted url reports the method and path', async () => {
    const response = await app.inject({ method: 'DELETE', url: '/v1/missing' });

    assert.equal(response.statusCode, 404);
    assert.equal(response.json<ErrorResponse>().message, 'Route DELETE:/v1/missing not found');
  });
});
