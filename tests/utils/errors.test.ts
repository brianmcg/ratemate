/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { z } from 'zod';
import type { AppInstance } from '@api/app.js';
import { resetState, startTestApp } from '@tests/helpers.js';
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

    app.post(
      '/__validates',
      { schema: { body: z.object({ number: z.number().int() }).strict() } },
      async () => ({ ok: true }),
    );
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
