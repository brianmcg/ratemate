/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { AppInstance } from '@api/app.js';
import { resetState, startTestApp } from '@api/test/helpers.js';
import type { ErrorResponse } from '@api/test/types.js';

describe('error contract', () => {
  let app: AppInstance;

  before(async () => {
    app = await startTestApp();

    // The only way to reach the 5xx branch without breaking a dependency.
    app.get('/__throws', async () => {
      throw new Error('connection string postgres://user:hunter2@db:5432 exploded');
    });
  });

  beforeEach(async () => {
    await resetState(app);
  });

  after(async () => {
    await app.close();
  });

  const keysOf = (body: ErrorResponse) => Object.keys(body).toSorted();
  const expected = ['error', 'message', 'requestId', 'statusCode'];

  test('a thrown error, a bad body, and an unrouted url share one shape', async () => {
    const responses = await Promise.all([
      app.inject({ url: '/v1/rooms/00000000-0000-4000-8000-000000000000' }),
      app.inject({
        method: 'POST',
        url: '/v1/rooms',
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

  test('a 4xx keeps its message, because it describes what the caller sent', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/rooms',
      headers: { 'content-type': 'application/json' },
      payload: { number: 'not a number', beds: 1 },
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
