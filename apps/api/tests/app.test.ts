/* oxlint-disable typescript/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { Type } from 'typebox';
import type { AppInstance } from '@api/app.js';
import { resetState, startTestApp } from '@tests/helpers.js';
import { hotelDocumentSchema, toHotelDocument } from '@api/routes/hotels/hotels.schema.js';
import { accountDocumentSchema, toAccountDocument } from '@api/routes/users/users.schema.js';
import { env } from '@api/utils/index.js';
import type { AccountDocument, HotelDocument } from 'schemas';
import type {
  ErrorResponse,
  OpenApiDocument,
  OpenApiOperation,
  OpenApiResponse,
} from '@tests/types.js';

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
      ownerId: '00000000-0000-4000-8000-000000000002',
      // Spread here too: the embedded owner is selected column by column, so it
      // can gain one exactly as the hotel can.
      owner: {
        ...addedLater,
        id: '00000000-0000-4000-8000-000000000002',
        email: 'probe@example.com',
        name: 'Probe',
        role: 'user',
        createdAt: now,
        updatedAt: now,
      },
      name: 'Seaview',
      createdAt: now,
      updatedAt: now,
    };
    const accountRow = {
      ...addedLater,
      id: '00000000-0000-4000-8000-000000000002',
      email: 'probe@example.com',
      name: 'Probe',
      role: 'user',
      createdAt: now,
      updatedAt: now,
    };

    // Excess-property checking does not apply to a spread, so the serializer is
    // the only thing between a new column and the wire.
    const hotelProbe = { schema: { response: { 200: hotelDocumentSchema } } };
    const accountProbe = { schema: { response: { 200: accountDocumentSchema } } };

    app.get('/__serializes-hotel', hotelProbe, async () => toHotelDocument(hotelRow));
    app.get('/__serializes-account', accountProbe, async () => toAccountDocument(accountRow));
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
    assert.equal(response.json<ErrorResponse>().errors[0]?.code, 'FST_ERR_VALIDATION');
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
    assert.equal(response.json<ErrorResponse>().errors[0]?.code, 'FST_ERR_VALIDATION');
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
    const account = await app.inject({ url: '/__serializes-account' });

    assert.equal(hotel.statusCode, 200);
    assert.equal(account.statusCode, 200);
    assert.ok(!hotel.payload.includes('internalNote'), 'a hotel column MUST NOT leak');
    assert.ok(!account.payload.includes('internalNote'), 'an account column MUST NOT leak');

    // The declared fields still arrive, so the assertions above cannot pass by the
    // response being empty.
    assert.equal(hotel.json<HotelDocument>().data.attributes.name, 'Seaview');
    assert.equal(account.json<AccountDocument>().data.attributes.name, 'Probe');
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

  // What the generator writes where a schema carries no description of its own.
  const placeholder = 'Default Response';

  // Every operation, flattened, each labelled the way a failure names it.
  const operations = () => {
    const found: Array<{ where: string; method: string; operation: OpenApiOperation }> = [];

    for (const [path, methods] of Object.entries(document.paths)) {
      for (const [method, operation] of Object.entries(methods)) {
        found.push({ where: `${method} ${path}`, method, operation });
      }
    }

    return found;
  };

  const responsesWhere = (isWanted: (status: number) => boolean) => {
    const found: Array<{ where: string; response: OpenApiResponse }> = [];

    for (const { where, operation } of operations()) {
      for (const [status, response] of Object.entries(operation.responses)) {
        if (isWanted(Number(status))) {
          found.push({ where: `${where} ${status}`, response });
        }
      }
    }

    return found;
  };

  // A status a client reads as a failure.
  const errorResponses = () => responsesWhere((status) => status >= 400);

  // MUST be 3.1: a nullable field renders as `type: 'null'`, which 3.0 refuses.
  test('is a version of OpenAPI that can express a nullable field', () => {
    assert.match(document.openapi, /^3\.1\./v);
  });

  test('carries every route, and nothing else', () => {
    assert.equal(Object.keys(document.paths).length, 10);
    assert.equal(operations().length, 16);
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

  // Reading the documentation MUST NOT spend a caller's allowance. The count
  // MUST exceed RATE_LIMIT_MAX, or this passes with the exemption removed.
  test('exempts the documentation from the rate limit', async () => {
    const asset = '/docs/static/swagger-ui.css';
    const spent = env.RATE_LIMIT_MAX + 20;
    const requests = Array.from({ length: spent }, async () => app.inject({ url: asset }));
    const responses = await Promise.all(requests);
    const statuses = new Set(responses.map(({ statusCode }) => statusCode));

    assert.deepEqual([...statuses], [200], `${spent} requests MUST all succeed`);
  });

  // A route added without either reads as an untitled entry in whatever a
  // client generates from this, so the gap fails here instead.
  test('titles and groups every operation', () => {
    const untitled = operations()
      .filter(({ operation }) => operation.tags?.length !== 1 || (operation.summary ?? '') === '')
      .map(({ where }) => where);

    assert.deepEqual(untitled, []);
  });

  test('groups into exactly the declared tags', () => {
    const declared = document.tags.map(({ name }) => name);
    const used = new Set(operations().flatMap(({ operation }) => operation.tags ?? []));

    assert.deepEqual(declared, ['Health', 'Auth', 'Hotels', 'Users']);
    assert.deepEqual([...used].toSorted(), declared.toSorted());
  });

  test('declares both halves of the session', () => {
    const declared = Object.keys(document.components.securitySchemes);

    assert.deepEqual(declared.toSorted(), ['csrfToken', 'sessionCookie']);
  });

  // An operation declaring nothing inherits the document default, which is the
  // session cookie. Only the two exceptions are stated per route.
  test('opens exactly the routes with no session to protect', () => {
    const open = operations()
      .filter(({ operation }) => operation.security?.length === 0)
      .map(({ where }) => where);

    assert.deepEqual(open.toSorted(), [
      'get /health/live',
      'get /health/ready',
      'post /v1/auth/login',
      'post /v1/auth/register',
    ]);
  });

  // Derived from the method, never counted: a count stays right when a new
  // mutating route omits the declaration, and fails only when one adds it.
  test('declares the token on every route that requires one', () => {
    const exempt = new Set(['post /v1/auth/register', 'post /v1/auth/login']);
    const mutating = new Set(['post', 'patch', 'delete']);

    const undeclared = operations()
      .filter(({ where, method, operation }) => {
        const schemes = operation.security?.flatMap((entry) => Object.keys(entry)) ?? [];

        return mutating.has(method) && !exempt.has(where) && !schemes.includes('csrfToken');
      })
      .map(({ where }) => where);

    assert.deepEqual(undeclared, []);
  });

  // Fastify sends no body for a 204 whatever the schema says, so the document
  // MUST NOT promise one.
  test('answers 204 with no body, and describes it', () => {
    const undocumented: string[] = [];
    let declared = 0;

    for (const { where, operation } of operations()) {
      const response = operation.responses['204'];

      if (response !== undefined) {
        declared += 1;

        if (response.content !== undefined || response.description === placeholder) {
          undocumented.push(where);
        }
      }
    }

    assert.equal(declared, 3);
    assert.deepEqual(undocumented, []);
  });

  // `errors` is the document's own field. A response carrying it inline is a
  // copy of the definition rather than a reference to it.
  test('references one Error definition rather than inlining it', () => {
    const inlined = errorResponses()
      .filter(({ response }) => {
        const schema = response.content?.['application/json'].schema;

        return schema?.properties?.errors !== undefined;
      })
      .map(({ where }) => where);

    assert.deepEqual(Object.keys(document.components.schemas), ['ErrorDocument']);
    assert.deepEqual(inlined, []);
  });

  // Prose is the whole of what a reader gets beyond the shape, and the generator
  // fills a missing one with a placeholder rather than failing.
  test('describes every response, not only the failures', () => {
    const undescribed = responsesWhere(() => true)
      .filter(({ response }) => response.description === placeholder)
      .map(({ where }) => where);

    assert.deepEqual(undescribed, []);
  });

  // Fastify serves a collection mounted at `/` under both spellings, and a
  // document naming the slashed one reads as a different resource.
  test('names every path without a trailing slash', () => {
    const slashed = Object.keys(document.paths).filter((path) => path.endsWith('/'));

    assert.deepEqual(slashed, []);
  });
});

// @fastify/cors defaults `methods` to 'GET,HEAD,POST' — apps/web's admin UI
// found this the hard way: a cross-origin PATCH/DELETE preflights fine but the
// browser then refuses to send the real request, which never reaches this
// server at all and so is invisible to every other test here.
describe('cors', () => {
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

  test('preflights a mutating verb from an allowed origin', async () => {
    const origin = env.CORS_ORIGINS[0] ?? '';

    const response = await app.inject({
      method: 'OPTIONS',
      url: '/v1/hotels/00000000-0000-4000-8000-000000000000',
      headers: {
        origin,
        'access-control-request-method': 'PATCH',
        'access-control-request-headers': 'content-type,x-csrf-token',
      },
    });

    const allowed = String(response.headers['access-control-allow-methods'] ?? '')
      .split(',')
      .map((method) => method.trim());

    assert.ok(allowed.includes('PATCH'), `PATCH MUST be allowed, got: ${allowed.join(', ')}`);
    assert.ok(allowed.includes('DELETE'), `DELETE MUST be allowed, got: ${allowed.join(', ')}`);
  });
});
