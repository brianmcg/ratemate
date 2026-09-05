/* oxlint-disable typescript/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { AppInstance } from '@api/app.js';
import { hotels } from '@api/db/schema/index.js';
import {
  authHeaders,
  hotelDocument,
  jsonHeaders,
  loginAs,
  loginAsAdmin,
  postHotel,
  readOwnHotel,
  resetState,
  startTestApp,
  type TestAuth,
} from '@tests/helpers.js';
import type {
  AccountResponse,
  ErrorResponse,
  HotelResponse,
  SessionResponse,
} from '@tests/types.js';

describe('own hotel routes', () => {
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

  // The raw response, because this suite asserts rejections as well as successes.
  const createHotel = async (auth: TestAuth, payload?: Record<string, unknown>) =>
    postHotel(app, auth, payload);

  test('creates the hotel and returns 201', async () => {
    const auth = await loginAs(app);

    const response = await createHotel(auth);

    assert.equal(response.statusCode, 201);
    assert.equal(response.json<HotelResponse>().data.attributes.name, 'Seaview');
  });

  // The operator's table renders the owner's name, so it MUST arrive with the
  // hotel rather than from a second list the client merges in. The embed is the
  // whole account, so a caller holding one may pass it anywhere an account goes.
  test('include=owner embeds the account /v1/users answers with', async () => {
    const auth = await loginAs(app, 'owner@example.com');
    const admin = await loginAsAdmin(app);

    await createHotel(auth);
    const read = await app.inject({
      url: '/v1/hotels/me?include=owner',
      headers: { cookie: auth.cookie },
    });
    const account = await app.inject({
      url: `/v1/users/${auth.userId}`,
      headers: { cookie: admin.cookie },
    });

    const hotel = read.json<HotelResponse>();

    assert.deepEqual(hotel.included, [account.json<AccountResponse>().data]);
    assert.equal(hotel.data.relationships.owner.data.id, auth.userId);
    assert.ok(!read.payload.includes('passwordHash'), 'the embed MUST NOT leak the hash');
  });

  // The include is what asks for the owner. Without it a hotel names one by id,
  // which is its own column and needs no join to report.
  test('a read without the include names the owner by id and embeds nothing', async () => {
    const auth = await loginAs(app, 'owner@example.com');

    await createHotel(auth);
    const read = await app.inject({ url: '/v1/hotels/me', headers: { cookie: auth.cookie } });

    assert.equal(read.json<HotelResponse>().data.relationships.owner.data.id, auth.userId);
    assert.equal(read.json<HotelResponse>().included, undefined);
  });

  // A write takes no include, so one sent to a write is a 400 rather than a
  // parameter answered as though it had been honoured.
  test('the writes answer without an owner, and refuse the include outright', async () => {
    const auth = await loginAs(app, 'owner@example.com');

    const created = await createHotel(auth);
    const hotelId = created.json<HotelResponse>().data.id;
    const patched = await app.inject({
      method: 'PATCH',
      url: '/v1/hotels/me',
      headers: jsonHeaders(auth),
      payload: hotelDocument({ name: 'Seaview Renamed' }, hotelId),
    });

    assert.equal(created.json<HotelResponse>().included, undefined);
    assert.equal(created.json<HotelResponse>().data.relationships.owner.data.id, auth.userId);
    assert.equal(patched.json<HotelResponse>().included, undefined);

    for (const [method, url] of [
      ['POST', '/v1/hotels'],
      ['PATCH', '/v1/hotels/me'],
      ['DELETE', `/v1/hotels/${hotelId}`],
    ] as const) {
      const response = await app.inject({
        method,
        url: `${url}?include=owner`,
        headers: jsonHeaders(auth),
        // A well-formed document, so the 400 can only be the include.
        ...(method === 'DELETE'
          ? {}
          : {
              payload: hotelDocument({ name: 'Seaview' }, method === 'PATCH' ? hotelId : undefined),
            }),
      });

      assert.equal(response.statusCode, 400, `${method} MUST refuse an include`);
    }
  });

  // The enum is the whole vocabulary, so an unknown or repeated value is a 400
  // rather than a word silently dropped.
  test('an include the API does not have is refused', async () => {
    const auth = await loginAs(app);
    await createHotel(auth);

    for (const include of ['nonsense', 'owner,owner', '']) {
      const response = await app.inject({
        url: `/v1/hotels/me?include=${include}`,
        headers: { cookie: auth.cookie },
      });

      assert.equal(response.statusCode, 400, `?include=${include} MUST be refused`);
    }
  });

  // `include` is the only parameter this route has. Before spec 0019 it declared
  // no querystring at all, which meant unchecked rather than strict, so the
  // additionalProperties refusal is asserted and not merely assumed.
  test('a query parameter the read does not have is refused', async () => {
    const auth = await loginAs(app);
    await createHotel(auth);

    for (const query of ['limit=1', 'includeOwner=true', 'include=owner&extra=1']) {
      const response = await app.inject({
        url: `/v1/hotels/me?${query}`,
        headers: { cookie: auth.cookie },
      });

      assert.equal(response.statusCode, 400, `?${query} MUST be refused`);
    }
  });

  // The account is bound to the hotel it creates.
  test('creating a hotel attaches it to the caller', async () => {
    const auth = await loginAs(app);
    const created = await createHotel(auth);

    const me = await app.inject({ url: '/v1/auth/me', headers: { cookie: auth.cookie } });

    assert.equal(me.json<SessionResponse>().hotelId, created.json<HotelResponse>().data.id);
  });

  // Zero or one, never two.
  test('a second hotel is refused', async () => {
    const auth = await loginAs(app);
    await createHotel(auth);

    const response = await createHotel(auth, { name: 'Hillside' });

    assert.equal(response.statusCode, 409);

    const stored = await app.db.select().from(hotels);
    assert.equal(stored.length, 1, 'the refused hotel MUST NOT be left behind');
  });

  // `hotels.owner_id` is UNIQUE, so the database itself — not a check-then-write
  // in application code — is what stops both of these succeeding.
  test('two simultaneous creates still leave exactly one hotel', async () => {
    const auth = await loginAs(app);

    const [first, second] = await Promise.all([
      createHotel(auth, { name: 'Seaview' }),
      createHotel(auth, { name: 'Hillside' }),
    ]);

    const codes = [first.statusCode, second.statusCode].toSorted((a, b) => a - b);
    const stored = await app.db.select().from(hotels);

    assert.deepEqual(codes, [201, 409]);
    assert.equal(stored.length, 1, 'the loser MUST NOT leave an ownerless hotel behind');
  });

  test('an anonymous caller cannot create a hotel', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/hotels',
      headers: { 'content-type': 'application/json' },
      payload: hotelDocument({ name: 'Seaview' }),
    });

    assert.equal(response.statusCode, 401);
  });

  test('creating without the csrf token is refused', async () => {
    const auth = await loginAs(app);

    const response = await app.inject({
      method: 'POST',
      url: '/v1/hotels',
      headers: { cookie: auth.cookie, 'content-type': 'application/json' },
      payload: hotelDocument({ name: 'Seaview' }),
    });

    assert.equal(response.statusCode, 403);
  });

  // Whitespace-only, not empty: a name MUST carry a non-whitespace character.
  test('rejects an empty name', async () => {
    const auth = await loginAs(app);

    const response = await createHotel(auth, { name: ' ' });
    const stored = await app.db.select().from(hotels);

    assert.equal(response.statusCode, 400);
    assert.equal(stored.length, 0, 'nothing MUST be stored');
  });

  // The route takes no hotel id, so the strict schema is what proves it.
  test('rejects a body carrying an id', async () => {
    const auth = await loginAs(app);

    const response = await createHotel(auth, {
      name: 'Seaview',
      id: '00000000-0000-4000-8000-000000000000',
    });

    assert.equal(response.statusCode, 400);
  });

  test('reads the caller own hotel back', async () => {
    const auth = await loginAs(app);
    await createHotel(auth);

    const response = await app.inject({ url: '/v1/hotels/me', headers: { cookie: auth.cookie } });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json<HotelResponse>().data.attributes.name, 'Seaview');
  });

  // There is no id in the path, so one account cannot ask for another's.
  test('each account reads only its own', async () => {
    const first = await loginAs(app, 'first@example.com');
    const second = await loginAs(app, 'second@example.com');
    await createHotel(first, { name: 'Seaview' });
    await createHotel(second, { name: 'Hillside' });

    const mine = await app.inject({ url: '/v1/hotels/me', headers: { cookie: first.cookie } });
    const theirs = await app.inject({ url: '/v1/hotels/me', headers: { cookie: second.cookie } });

    assert.equal(mine.json<HotelResponse>().data.attributes.name, 'Seaview');
    assert.equal(theirs.json<HotelResponse>().data.attributes.name, 'Hillside');
  });

  test('an account with no hotel yet is refused', async () => {
    const auth = await loginAs(app);

    const response = await app.inject({ url: '/v1/hotels/me', headers: { cookie: auth.cookie } });

    assert.equal(response.statusCode, 403);
  });

  test('an anonymous caller cannot read a hotel', async () => {
    const response = await app.inject({ url: '/v1/hotels/me' });

    assert.equal(response.statusCode, 401);
  });

  // Names are stored raw and encoded by whatever renders them. This test exists to
  // fail if someone adds input sanitisation.
  const hostileName = '<script>alert(1)</script> & "quoted" \'sq\' </div>';

  test('a hostile name is stored and returned byte for byte', async () => {
    const auth = await loginAs(app);

    const created = await createHotel(auth, { name: hostileName });
    const read = await app.inject({ url: '/v1/hotels/me', headers: { cookie: auth.cookie } });
    const [stored] = await app.db.select().from(hotels);

    assert.equal(created.json<HotelResponse>().data.attributes.name, hostileName);
    assert.equal(read.json<HotelResponse>().data.attributes.name, hostileName);
    assert.equal(
      stored?.name,
      hostileName,
      'the database MUST hold the original, not an escaping of it',
    );
  });

  // Nosniff plus this content type is what stops a browser pointed straight at
  // the endpoint rendering the payload as HTML.
  test('a hostile name is served as json, never as html', async () => {
    const auth = await loginAs(app);
    await createHotel(auth, { name: hostileName });

    const response = await app.inject({ url: '/v1/hotels/me', headers: { cookie: auth.cookie } });

    assert.match(String(response.headers['content-type']), /^application\/json/v);
    assert.equal(response.headers['x-content-type-options'], 'nosniff');
  });

  // A tenant naming someone else's hotel is the case this tree has to get right.
  test('an owner may address their hotel by id as well as by me', async () => {
    const auth = await loginAs(app);
    const created = await createHotel(auth);
    const hotel = created.json<HotelResponse>().data;

    const response = await app.inject({
      url: `/v1/hotels/${hotel.id}`,
      headers: { cookie: auth.cookie },
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json<HotelResponse>().data.attributes.name, 'Seaview');
  });

  test('another hotel answers 404 on read, rename and delete alike', async () => {
    const mine = await loginAs(app, 'first@example.com');
    await createHotel(mine, { name: 'Seaview' });
    const theirs = await loginAs(app, 'second@example.com');
    const created = await createHotel(theirs, { name: 'Hillside' });
    const theirHotel = created.json<HotelResponse>().data;

    const read = await app.inject({
      url: `/v1/hotels/${theirHotel.id}`,
      headers: { cookie: mine.cookie },
    });
    const renamed = await app.inject({
      method: 'PATCH',
      url: `/v1/hotels/${theirHotel.id}`,
      headers: jsonHeaders(mine),
      payload: hotelDocument({ name: 'Stolen' }, theirHotel.id),
    });
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/v1/hotels/${theirHotel.id}`,
      headers: authHeaders(mine),
    });

    assert.deepEqual(
      [read.statusCode, renamed.statusCode, deleted.statusCode],
      [404, 404, 404],
      'existence MUST NOT be disclosed on any verb',
    );

    const survivor = await app.inject({ url: '/v1/hotels/me', headers: { cookie: theirs.cookie } });
    assert.equal(
      survivor.json<HotelResponse>().data.attributes.name,
      'Hillside',
      'the row MUST be untouched',
    );
  });

  // Admin's create path is not self-service: it MUST name an owner.
  test('an admin omitting ownerId is refused, not silently self-owned', async () => {
    const admin = await loginAsAdmin(app);

    const response = await createHotel(admin, { name: 'Should not exist' });

    assert.equal(response.statusCode, 400);

    const me = await app.inject({ url: '/v1/auth/me', headers: { cookie: admin.cookie } });
    assert.equal(me.json<SessionResponse>().hotelId, null, 'the admin MUST still own none');
  });

  // A non-admin has no permission to name an owner, even their own id.
  test('a non-admin sending ownerId is refused', async () => {
    const auth = await loginAs(app);

    const response = await createHotel(auth, { name: 'Seaview', ownerId: auth.userId });

    assert.equal(response.statusCode, 403);
  });

  // The database's own UNIQUE constraint on owner_id, surfaced as the same
  // 409 the self-service path answers with.
  test('an admin targeting an already-owned user gets 409', async () => {
    const owner = await loginAs(app);
    await createHotel(owner);
    const admin = await loginAsAdmin(app);

    const response = await createHotel(admin, { name: 'Hillside', ownerId: owner.userId });

    assert.equal(response.statusCode, 409);
  });

  // The foreign key on owner_id, surfaced as 404 rather than a 500.
  test('an admin targeting a nonexistent user gets 404', async () => {
    const admin = await loginAsAdmin(app);

    const response = await createHotel(admin, {
      name: 'Hillside',
      ownerId: '00000000-0000-4000-8000-000000000000',
    });

    assert.equal(response.statusCode, 404);
  });

  // A PATCH document names the resource it addresses, so the id is read back
  // first. A caller with no hotel has none to read: it sends this one, and the
  // scope hook refuses before the id is ever compared.
  const noHotelId = '00000000-0000-4000-8000-0000000000ff';

  const rename = async (auth: TestAuth, name: unknown) => {
    const current = await readOwnHotel(app, auth);
    const id = current.statusCode === 200 ? current.json<HotelResponse>().data.id : noHotelId;

    return app.inject({
      method: 'PATCH',
      url: '/v1/hotels/me',
      headers: jsonHeaders(auth),
      payload: hotelDocument({ name }, id),
    });
  };

  const remove = async (auth: TestAuth) =>
    app.inject({
      method: 'DELETE',
      url: '/v1/hotels/me',
      headers: authHeaders(auth),
    });

  test('renames the hotel', async () => {
    const auth = await loginAs(app);
    await createHotel(auth);

    const response = await rename(auth, 'The Grand');

    assert.equal(response.statusCode, 200);
    assert.equal(response.json<HotelResponse>().data.attributes.name, 'The Grand');
  });

  // The stored row is asserted as well as the response: a trim applied on the way
  // out would satisfy a response-only assertion over a padded name in the database.
  test('a surrounding-whitespace name is stored trimmed on create', async () => {
    const auth = await loginAs(app);

    const created = await createHotel(auth, { name: '  Seaview  ' });
    const [stored] = await app.db.select().from(hotels);

    assert.equal(created.statusCode, 201);
    assert.equal(created.json<HotelResponse>().data.attributes.name, 'Seaview');
    assert.equal(stored?.name, 'Seaview', 'the database MUST hold the trimmed name');
  });

  test('a surrounding-whitespace name is stored trimmed on rename', async () => {
    const auth = await loginAs(app);
    await createHotel(auth);

    const response = await rename(auth, '  The Grand  ');
    const [stored] = await app.db.select().from(hotels);

    assert.equal(response.statusCode, 200);
    assert.equal(response.json<HotelResponse>().data.attributes.name, 'The Grand');
    assert.equal(stored?.name, 'The Grand', 'the database MUST hold the trimmed name');
  });

  // `maxLength` measures what the caller sent, not what the service stores, so
  // padding cannot buy characters and nothing is silently truncated to fit.
  test('a name over the limit is refused, not trimmed to fit', async () => {
    const auth = await loginAs(app);

    const atTheLimit = await createHotel(auth, { name: 'a'.repeat(256) });
    const overIt = await rename(auth, `  ${'a'.repeat(256)}`);
    const [stored] = await app.db.select().from(hotels);

    assert.equal(atTheLimit.statusCode, 201);
    assert.equal(overIt.statusCode, 400, '258 characters MUST be refused, trimmable or not');
    assert.equal(stored?.name, 'a'.repeat(256), 'a refused rename MUST leave the name alone');
  });

  // Coercion belongs to the query string, not to JSON that already has types: a
  // coercing body schema would store a hotel named "42".
  test('a name that is not a string is refused, not coerced', async () => {
    const auth = await loginAs(app);

    const response = await createHotel(auth, { name: 42 });
    const stored = await app.db.select().from(hotels);

    assert.equal(response.statusCode, 400);
    assert.equal(stored.length, 0, 'nothing MUST be stored');
  });

  test('a rename touches only the caller own hotel', async () => {
    const first = await loginAs(app, 'first@example.com');
    const second = await loginAs(app, 'second@example.com');
    await createHotel(first, { name: 'Seaview' });
    await createHotel(second, { name: 'Hillside' });

    await rename(first, 'Renamed');

    const theirs = await app.inject({ url: '/v1/hotels/me', headers: { cookie: second.cookie } });
    assert.equal(theirs.json<HotelResponse>().data.attributes.name, 'Hillside');
  });

  test('rejects an empty rename', async () => {
    const auth = await loginAs(app);
    await createHotel(auth);

    const response = await rename(auth, ' ');
    const [stored] = await app.db.select().from(hotels);

    assert.equal(response.statusCode, 400);
    assert.equal(stored?.name, 'Seaview', 'a refused rename MUST leave the name alone');
  });

  test('a rename needs a session, a hotel and a csrf token', async () => {
    const auth = await loginAs(app);

    const noHotel = await rename(auth, 'The Grand');
    await createHotel(auth);
    const anonymous = await app.inject({
      method: 'PATCH',
      url: '/v1/hotels/me',
      headers: { 'content-type': 'application/json' },
      payload: hotelDocument({ name: 'The Grand' }, noHotelId),
    });
    const noToken = await app.inject({
      method: 'PATCH',
      url: '/v1/hotels/me',
      headers: { cookie: auth.cookie, 'content-type': 'application/json' },
      payload: hotelDocument({ name: 'The Grand' }, noHotelId),
    });

    assert.equal(noHotel.statusCode, 403);
    assert.equal(anonymous.statusCode, 401);
    assert.equal(noToken.statusCode, 403);
  });

  test('deletes the hotel', async () => {
    const auth = await loginAs(app);
    await createHotel(auth);

    const response = await remove(auth);

    const stored = await app.db.select().from(hotels);

    assert.equal(response.statusCode, 204);
    assert.equal(response.payload, '', 'a 204 MUST carry no body');
    assert.equal(stored.length, 0);
  });

  // ON DELETE SET NULL: the account survives its hotel and returns to zero.
  test('deleting frees the owner rather than deleting them', async () => {
    const auth = await loginAs(app);
    await createHotel(auth);

    await remove(auth);

    const me = await app.inject({ url: '/v1/auth/me', headers: { cookie: auth.cookie } });
    assert.equal(me.statusCode, 200, 'the account MUST survive');
    assert.equal(me.json<SessionResponse>().hotelId, null);
  });

  // Zero or one is a current state, not a lifetime cap.
  test('the owner may create another afterwards', async () => {
    const auth = await loginAs(app);
    await createHotel(auth, { name: 'Seaview' });
    await remove(auth);

    const response = await createHotel(auth, { name: 'Hillside' });

    assert.equal(response.statusCode, 201);
    assert.equal(response.json<HotelResponse>().data.attributes.name, 'Hillside');
  });

  test('a delete needs a session, a hotel and a csrf token', async () => {
    const auth = await loginAs(app);

    const noHotel = await remove(auth);
    await createHotel(auth);
    const anonymous = await app.inject({ method: 'DELETE', url: '/v1/hotels/me' });
    const noToken = await app.inject({
      method: 'DELETE',
      url: '/v1/hotels/me',
      headers: { cookie: auth.cookie },
    });

    assert.equal(noHotel.statusCode, 403);
    assert.equal(anonymous.statusCode, 401);
    assert.equal(noToken.statusCode, 403);
  });
});

// The identity rules are the specification's, and none of them is a validation
// failure: each document below is well-formed, and the endpoint it was sent to
// is what makes it wrong.
describe('a write document names what it addresses', () => {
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

  test('a create names the resource it made in Location', async () => {
    const auth = await loginAs(app);

    const response = await postHotel(app, auth);
    const id = response.json<HotelResponse>().data.id;

    assert.equal(response.statusCode, 201);
    assert.equal(response.headers.location, `/v1/hotels/${id}`);
  });

  test('a create for the wrong collection answers 409', async () => {
    const auth = await loginAs(app);

    const response = await app.inject({
      method: 'POST',
      url: '/v1/hotels',
      headers: jsonHeaders(auth),
      payload: { data: { type: 'users', attributes: { name: 'Seaview' } } },
    });

    assert.equal(response.statusCode, 409);
    assert.equal(response.json<ErrorResponse>().errors[0]?.code, 'ERR_RESOURCE_TYPE_MISMATCH');
  });

  // The server assigns ids. 403 rather than 409: the request is unsupported,
  // not in conflict with anything already here.
  test('a create carrying its own id answers 403', async () => {
    const auth = await loginAs(app);

    const response = await app.inject({
      method: 'POST',
      url: '/v1/hotels',
      headers: jsonHeaders(auth),
      payload: hotelDocument({ name: 'Seaview' }, '00000000-0000-4000-8000-000000000001'),
    });

    assert.equal(response.statusCode, 403);
    assert.equal(response.json<ErrorResponse>().errors[0]?.code, 'ERR_CLIENT_ID_UNSUPPORTED');
  });

  test('a rename naming another hotel answers 409', async () => {
    const auth = await loginAs(app);
    const created = (await postHotel(app, auth)).json<HotelResponse>().data;

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/hotels/${created.id}`,
      headers: jsonHeaders(auth),
      payload: hotelDocument({ name: 'Stolen' }, '00000000-0000-4000-8000-000000000001'),
    });

    assert.equal(response.statusCode, 409);
    assert.equal(response.json<ErrorResponse>().errors[0]?.code, 'ERR_RESOURCE_ID_MISMATCH');
  });

  // `me` addresses the hotel the session owns, so a document naming that uuid
  // names the same resource and MUST be accepted.
  test('a rename through me accepts the uuid it resolves to', async () => {
    const auth = await loginAs(app);
    const created = (await postHotel(app, auth)).json<HotelResponse>().data;

    const response = await app.inject({
      method: 'PATCH',
      url: '/v1/hotels/me',
      headers: jsonHeaders(auth),
      payload: hotelDocument({ name: 'The Grand' }, created.id),
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json<HotelResponse>().data.attributes.name, 'The Grand');
  });

  // The message names the type the collection is made of, never the one the
  // caller sent: that text is theirs, and a frontend may render it.
  test('the refusal does not echo the type the caller sent', async () => {
    const auth = await loginAs(app);
    const hostile = '<img src=x onerror=alert(1)>';

    const response = await app.inject({
      method: 'POST',
      url: '/v1/hotels',
      headers: jsonHeaders(auth),
      payload: { data: { type: hostile, attributes: { name: 'Seaview' } } },
    });

    assert.equal(response.statusCode, 409);
    assert.doesNotMatch(response.payload, /<img|onerror/v);
  });
});
