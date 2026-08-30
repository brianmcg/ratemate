/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { Type } from 'typebox';
import type { AppInstance } from '@api/app.js';
import { resetState, startTestApp } from '@tests/helpers.js';
import { hotelResponseSchema, toHotelResponse } from '@api/routes/hotels/hotels.schema.js';
import { roomResponseSchema, toRoomResponse } from '@api/routes/rooms/rooms.schema.js';
import type { ErrorResponse, OpenApiDocument, OpenApiResponse } from '@tests/types.js';

// The schema compilers buildApp installs, which every route inherits and no
// route restates. Each one fails open: the route keeps answering and quietly
// stops enforcing, so nothing but these probes would notice it change.
//
// Registered on the root instance, so they also prove the root compiles JSON
// Schema at all.
describe('app schema configuration', () => {
  let app: AppInstance;

  before(async () => {
    app = await startTestApp();

    // A body carries real types already. The query string carries only text.
    // One instance serves both, and picks its ajv by httpPart.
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

  // Fastify defaults ajv to removeAdditional: true, under which an unknown key
  // is STRIPPED and the route answers 200. Every strict schema in this codebase
  // depends on the rejection instead. buildApp sets it to false.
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

  // Regression: ajv coerces by default, and Fastify applies one config to every
  // part of a request. A JSON body already carries real types, so coercing one
  // rewrites what the caller sent -- `{"name": 42}` became the hotel name "42",
  // and `{"number": true}` became room number 1. buildValidator turns coercion
  // off for the body only.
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
});

// The document is generated from the schemas the routes already declare, so
// what it lists is the coverage. A route added without one is the gap this
// count catches.
describe('openapi document', () => {
  let app: AppInstance;
  let document: OpenApiDocument;

  before(async () => {
    // Its own instance: the probe routes the suite above registers would be
    // collected by the generator and counted here.
    app = await startTestApp();

    const response = await app.inject({ url: '/docs/json' });

    assert.equal(response.statusCode, 200);
    document = response.json<OpenApiDocument>();
  });

  after(async () => {
    await app.close();
  });

  // Every response a route declares for a status a client reads as a failure.
  const errorResponses = () => {
    const found: Array<{ where: string; response: OpenApiResponse }> = [];

    for (const [path, operations] of Object.entries(document.paths)) {
      for (const [method, operation] of Object.entries(operations)) {
        for (const [status, response] of Object.entries(operation.responses)) {
          if (Number(status) >= 400) {
            found.push({ where: `${method} ${path} ${status}`, response });
          }
        }
      }
    }

    return found;
  };

  test('is a version of OpenAPI that Postman imports', () => {
    assert.match(document.openapi, /^3\./v);
  });

  test('carries every route, and nothing else', () => {
    const operations = Object.values(document.paths).flatMap((path) => Object.keys(path));

    assert.equal(Object.keys(document.paths).length, 11);
    assert.equal(operations.length, 17);
  });

  test('reaches every mounted prefix', () => {
    const paths = Object.keys(document.paths);
    const prefixes = ['/health', '/v1/auth', '/v1/hotels', '/v1/users'];
    const isCovered = (prefix: string) => paths.some((path) => path.startsWith(prefix));
    const uncovered = prefixes.filter((prefix) => !isCovered(prefix));

    assert.deepEqual(uncovered, []);
  });

  test('does not document the routes that serve it', () => {
    const documented = Object.keys(document.paths).filter((path) => path.startsWith('/docs'));

    assert.deepEqual(documented, []);
  });

  // The premise this was planned on -- that the UI needs its own policy -- does
  // not hold: it loads same-origin files, and `default-src 'self'` allows them.
  // A relaxation here would widen the policy for nothing, so the test is that
  // the two paths carry the SAME header.
  test('serves the UI under the unrelaxed policy', async () => {
    const [ui, route] = await Promise.all([
      app.inject({ url: '/docs' }),
      app.inject({ url: '/v1/users' }),
    ]);

    assert.equal(ui.statusCode, 200);
    assert.equal(ui.headers['content-security-policy'], route.headers['content-security-policy']);
    assert.match(String(ui.headers['content-security-policy']), /script-src 'self'/v);
  });

  // Nothing inline is what makes the policy above sufficient.
  test('serves a UI page with no inline script', async () => {
    const page = await app.inject({ url: '/docs' });

    assert.doesNotMatch(page.payload, /<script(?![^>]+src=)/v);
    assert.match(page.payload, /<script src="\/docs\/static\//v);
  });

  // A page issues several requests to render, and the limiter covers every
  // route it is not told to skip.
  test('exempts the documentation from the rate limit', async () => {
    const asset = '/docs/static/swagger-ui.css';
    const requests = Array.from({ length: 12 }, async () => app.inject({ url: asset }));
    const responses = await Promise.all(requests);
    const statuses = new Set(responses.map(({ statusCode }) => statusCode));

    assert.deepEqual([...statuses], [200]);
  });

  // A route added without either reads as an untitled entry in whatever a
  // client generates from this, so the gap fails here instead.
  test('titles and groups every operation', () => {
    const untitled: string[] = [];

    for (const [path, operations] of Object.entries(document.paths)) {
      for (const [method, operation] of Object.entries(operations)) {
        const summary = operation.summary ?? '';

        if (operation.tags?.length !== 1 || summary.length === 0) {
          untitled.push(`${method} ${path}`);
        }
      }
    }

    assert.deepEqual(untitled, []);
  });

  test('groups into exactly the declared tags', () => {
    const declared = document.tags.map(({ name }) => name);
    const used = new Set<string>();

    for (const operations of Object.values(document.paths)) {
      for (const operation of Object.values(operations)) {
        for (const name of operation.tags ?? []) {
          used.add(name);
        }
      }
    }

    assert.deepEqual(declared, ['Health', 'Auth', 'Hotels', 'Rooms', 'Users']);
    assert.deepEqual([...used].toSorted(), declared.toSorted());
  });

  test('declares both halves of the session', () => {
    const declared = Object.keys(document.components.securitySchemes);

    assert.deepEqual(declared.toSorted(), ['csrfToken', 'sessionCookie']);
  });

  // An operation declaring nothing inherits the document default, which is the
  // session cookie. Only the two exceptions are stated per route.
  test('opens exactly the routes with no session to protect', () => {
    const open: string[] = [];
    const guarded: string[] = [];

    for (const [path, operations] of Object.entries(document.paths)) {
      for (const [method, operation] of Object.entries(operations)) {
        const schemes = operation.security?.flatMap((entry) => Object.keys(entry)) ?? [];

        if (operation.security?.length === 0) {
          open.push(`${method} ${path}`);
        }

        if (schemes.includes('csrfToken')) {
          guarded.push(`${method} ${path}`);
        }
      }
    }

    assert.deepEqual(open.toSorted(), [
      'get /health/live',
      'get /health/ready',
      'post /v1/auth/login',
      'post /v1/auth/register',
    ]);
    assert.equal(guarded.length, 7);
  });

  // Fastify sends no body for a 204 whatever the schema says, so the document
  // MUST NOT promise one.
  test('answers 204 with no body, and describes it', () => {
    const undocumented: string[] = [];
    let declared = 0;

    for (const operations of Object.values(document.paths)) {
      for (const [method, operation] of Object.entries(operations)) {
        const response = operation.responses['204'];

        if (response !== undefined) {
          declared += 1;

          if (response.content !== undefined || response.description === 'Default Response') {
            undocumented.push(method);
          }
        }
      }
    }

    assert.equal(declared, 3);
    assert.deepEqual(undocumented, []);
  });

  test('references one Error definition rather than inlining it', () => {
    const inlined = errorResponses()
      .filter(({ response }) => {
        const schema = response.content?.['application/json'].schema;

        return schema?.properties?.requestId !== undefined;
      })
      .map(({ where }) => where);

    assert.deepEqual(Object.keys(document.components.schemas), ['Error']);
    assert.deepEqual(inlined, []);
  });

  // The envelope's own field. A response carrying it inline is a copy of the
  // definition rather than a reference to it.
  test('describes every error response', () => {
    // What the generator emits for a response that declares none.
    const generated = 'Default Response';
    const undescribed = errorResponses()
      .filter(({ response }) => response.description === generated)
      .map(({ where }) => where);

    assert.deepEqual(undescribed, []);
  });
});
