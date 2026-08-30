/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { Type } from 'typebox';
import type { AppInstance } from '@api/app.js';
import { resetState, startTestApp } from '@tests/helpers.js';
import { env, RoomNotFound } from '@api/utils/index.js';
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

    // A 400 this suite can provoke without an application route. What the
    // compilers themselves do with a body is tests/app.test.ts.
    app.post(
      '/__validates',
      {
        schema: {
          body: Type.Object({ number: Type.Integer() }, { additionalProperties: false }),
        },
      },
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

  // Every route that can answer 400 declares errorResponseSchema for it, so a
  // 400 is written by fast-json-stringify rather than JSON.stringify. The
  // serializer follows the schema and drops what the schema does not declare,
  // so a handler and a schema that drifted would truncate the error contract
  // without failing. The probe above carries no response map and cannot catch
  // that; this is a real route.
  test('a declared 400 keeps the whole error shape', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      headers: { 'content-type': 'application/json' },
      payload: { email: 'not-an-email', password: 'a-long-enough-password' },
    });

    const body = response.json<ErrorResponse>();

    assert.equal(response.statusCode, 400);
    assert.deepEqual(keysOf(body), expected);
    assert.equal(body.code, 'FST_ERR_VALIDATION');
    assert.notEqual(body.requestId, '', 'the reqId the logs carry MUST survive serialization');
  });

  // A 429 is the one error body this API does not raise itself: the rate-limit
  // plugin throws it and errorHandler shapes what it threw. Declaring 429 means
  // fast-json-stringify writes it, so a plugin upgrade that changed the shape
  // would be silently truncated to the schema rather than noticed. The limiter
  // suite provokes 429s through probe routes, which carry no response map and
  // so cannot see this.
  test('a declared 429 keeps the whole error shape', async () => {
    const login = async () =>
      app.inject({
        method: 'POST',
        url: '/v1/auth/login',
        headers: { 'content-type': 'application/json' },
        payload: { email: 'nobody@example.com', password: 'a-wrong-password' },
      });

    // One past the allowance. Sequential: the limiter counts requests, not
    // concurrency.
    let response = await login();

    for (let spent = 0; spent < env.AUTH_RATE_LIMIT_MAX; spent += 1) {
      // eslint-disable-next-line no-await-in-loop -- sequential on purpose
      response = await login();
    }

    const body = response.json<ErrorResponse>();

    assert.equal(response.statusCode, 429, 'the auth allowance MUST be spent by now');
    assert.deepEqual(keysOf(body), expected);
    assert.equal(body.error, 'Too Many Requests');
    // Regression: the plugin's default error carries no code, so the handler
    // fell back to ERR_INTERNAL and a throttled client read the answer as a
    // server failure. errorResponseBuilder returns a declared error instead.
    assert.equal(body.code, 'ERR_RATE_LIMIT_EXCEEDED');
    assert.match(body.message, /retry in/v);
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
