/* oxlint-disable typescript/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { LightMyRequestResponse } from 'fastify';
import { Type } from 'typebox';
import type { AppInstance } from '@api/app.js';
import { resetState, startTestApp } from '@tests/helpers.js';
import { env, errorResponse, HotelNotFound } from '@api/utils/index.js';
import type { ErrorObjectResponse, ErrorResponse } from '@tests/types.js';

const firstError = (response: LightMyRequestResponse): ErrorObjectResponse => {
  const [first] = response.json<ErrorResponse>().errors;

  assert.ok(first, 'a failure MUST carry at least one error object');

  return first;
};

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
      throw new HotelNotFound();
    });

    // Carries the 500 declaration every /v1 route does, which is what puts the
    // body through fast-json-stringify. `/__throws` above declares none, so it
    // cannot see a truncation.
    app.get(
      '/__throws-declared',
      { schema: { response: { 500: errorResponse[500] } } },
      async () => {
        throw new Error('connection string postgres://user:hunter2@db:5432 exploded');
      },
    );

    // A dependency raising a 4xx outside the error registry, which is what the
    // rate-limit plugin did before errorResponseBuilder was set.
    app.get('/__codeless', async () => {
      throw Object.assign(new Error('a plugin refused this'), { statusCode: 400 });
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

  // `source` is deliberately absent: only a failure with a location carries one.
  const keysOf = (error: ErrorObjectResponse) => Object.keys(error).toSorted();
  const expected = ['code', 'detail', 'id', 'status', 'title'];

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

    // Every failure is a document carrying exactly `errors`, and every error in
    // one carries the five members that do not depend on what failed.
    assert.deepEqual(
      responses.map((response) => Object.keys(response.json<ErrorResponse>())),
      [['errors'], ['errors'], ['errors'], ['errors']],
    );

    assert.deepEqual(
      responses.map((response) => expected.filter((key) => key in firstError(response))),
      [expected, expected, expected, expected],
    );

    assert.deepEqual(
      responses.map((response) => response.statusCode),
      [404, 400, 404, 500],
    );
  });

  // A pointer names where in the body the failure is, so a form can mark the
  // field rather than re-deriving it from prose.
  test('a body validation failure locates itself with a json pointer', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/__validates',
      headers: { 'content-type': 'application/json' },
      payload: { number: 'not a number' },
    });

    assert.deepEqual(firstError(response).source, { pointer: '/number' });
  });

  // Prose is not an identifier. A client MUST be able to tell one 409 from
  // another without matching on a sentence that may be reworded.
  test('a deliberate error carries its own machine-readable code', async () => {
    const response = await app.inject({ url: '/__missing' });

    assert.equal(firstError(response).code, 'ERR_HOTEL_NOT_FOUND');
  });

  // Fastify sets this code itself, so the handler MUST pass it through.
  test('a validation failure carries fastify own code', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/__validates',
      headers: { 'content-type': 'application/json' },
      payload: { number: 'not a number' },
    });

    assert.equal(firstError(response).code, 'FST_ERR_VALIDATION');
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

  // The serializer follows the schema and drops what it does not declare, so a
  // drifted handler truncates the contract silently. The probe above cannot see it.
  test('a declared 400 keeps the whole error shape', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      headers: { 'content-type': 'application/json' },
      payload: { email: 'not-an-email', password: 'a-long-enough-password' },
    });

    const body = firstError(response);

    assert.equal(response.statusCode, 400);
    assert.deepEqual(keysOf(body), [...expected, 'source'].toSorted());
    assert.equal(body.code, 'FST_ERR_VALIDATION');
    assert.notEqual(body.id, '', 'the reqId the logs carry MUST survive serialization');
  });

  // A 429 is the one error body this API does not raise itself, so a plugin
  // upgrade that changed the shape would be truncated rather than noticed.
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
      // oxlint-disable-next-line no-await-in-loop -- sequential on purpose
      response = await login();
    }

    const body = firstError(response);

    assert.equal(response.statusCode, 429, 'the auth allowance MUST be spent by now');
    assert.deepEqual(keysOf(body), expected);
    assert.equal(body.title, 'Too Many Requests');
    // The plugin's default error carries no code, which the handler would report
    // as ERR_INTERNAL: a throttled client MUST NOT read a 429 as a server failure.
    assert.equal(body.code, 'ERR_RATE_LIMIT_EXCEEDED');
    assert.match(body.detail, /retry in/v);
  });

  // The serializer drops what the schema does not declare, so a declared 500 is
  // the one that truncates silently if the handler and the schema drift apart.
  test('a declared 500 keeps the whole error shape', async () => {
    const response = await app.inject({ url: '/__throws-declared' });
    const body = firstError(response);

    assert.equal(response.statusCode, 500);
    assert.deepEqual(keysOf(body), expected);
    assert.equal(body.code, 'ERR_INTERNAL');
    assert.notEqual(body.id, '', 'the reqId the logs carry MUST survive serialization');
    assert.doesNotMatch(response.payload, /hunter2|postgres:\/\//v);
  });

  // The message is pinned as well as the code: the handler builds this from the
  // declared RouteNotFound, and nothing else would catch the two drifting apart.
  test('an unrouted url carries a code too', async () => {
    const response = await app.inject({ url: '/v1/nope' });
    const body = firstError(response);

    assert.equal(body.code, 'ERR_ROUTE_NOT_FOUND');
    assert.equal(body.detail, 'Route GET:/v1/nope not found');
  });

  // ERR_INTERNAL on a 4xx tells a client to retry a request only it can fix, and
  // makes a plugin's sloppy 400 indistinguishable from a real failure in the logs.
  test('a 4xx raised without a code is not reported as the 5xx one', async () => {
    const response = await app.inject({ url: '/__codeless' });
    const body = firstError(response);

    assert.equal(response.statusCode, 400);
    assert.equal(body.code, 'ERR_UNSPECIFIED');
    assert.equal(body.detail, 'a plugin refused this');
  });

  // A 5xx MUST NOT disclose the underlying failure, and a driver's own code is
  // part of that failure.
  test('a 5xx reports a generic code, not the one it was thrown with', async () => {
    const response = await app.inject({ url: '/__throws' });

    const body = firstError(response);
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

    const body = firstError(response);

    assert.equal(response.statusCode, 400);
    assert.equal(body.title, 'Bad Request');
    assert.match(body.detail, /number/v);
  });

  // A driver failure's message is the failing SQL, so a 5xx MUST NOT return it.
  test('a 5xx leaks nothing from the thrown error', async () => {
    const response = await app.inject({ url: '/__throws' });
    const body = firstError(response);

    assert.equal(response.statusCode, 500);
    assert.equal(body.title, 'Internal Server Error');
    assert.equal(body.detail, 'Internal Server Error');

    const serialised = JSON.stringify(body);
    const secrets = ['hunter2', 'postgres://', 'exploded', 'db:5432'];
    const leaked = secrets.filter((secret) => serialised.includes(secret));

    assert.deepEqual(leaked, [], 'the thrown error must not reach the caller');
  });

  test('every error carries the request id that the logs record', async () => {
    const response = await app.inject({ url: '/v1/nope' });

    assert.match(firstError(response).id, /^req-/v);
  });

  test('an unrouted url reports the method and path', async () => {
    const response = await app.inject({ method: 'DELETE', url: '/v1/missing' });

    assert.equal(response.statusCode, 404);
    assert.equal(firstError(response).detail, 'Route DELETE:/v1/missing not found');
  });
});
