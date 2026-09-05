/* oxlint-disable typescript/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { LightMyRequestResponse } from 'fastify';
import type { AppInstance } from '@api/app.js';
import { hotels, users } from '@api/db/schema/index.js';
import {
  authHeaders,
  createHotel,
  hotelDocument,
  jsonHeaders,
  loginAs,
  loginAsAdmin,
  readOwnHotel,
  resetState,
  startTestApp,
} from '@tests/helpers.js';
import type { ErrorResponse, HotelListResponse, HotelResponse } from '@tests/types.js';

// There is no separate admin surface, so a resource added to the hotels tree
// SHOULD gain its operator cases here rather than in a new file.
describe('the operator traversing the hotels tree', () => {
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

  // An ordinary account that owns a hotel.
  const tenant = async (email: string, name: string) => {
    const auth = await loginAs(app, email);
    const hotel = await createHotel(app, auth, name);

    return { ...auth, hotelId: hotel.id };
  };

  test('lists every hotel, across owners', async () => {
    const first = await tenant('first@example.com', 'Seaview');
    const second = await tenant('second@example.com', 'Hillside');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({ url: '/v1/hotels', headers: { cookie: admin.cookie } });

    assert.equal(response.statusCode, 200);

    const body = response.json<HotelListResponse>();
    assert.deepEqual(
      body.data.map((hotel) => hotel.id).toSorted(),
      [first.hotelId, second.hotelId].toSorted(),
    );
  });

  // A payload in a tenant's hotel name runs with an admin session on the operator's
  // screen. The API delivers it unaltered; encoding is the renderer's job.
  test('a tenant name reaches the operator listing unaltered', async () => {
    const hostile = '<img src=x onerror=alert(document.cookie)>';
    const auth = await loginAs(app, 'first@example.com');
    await createHotel(app, auth, hostile);
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/hotels',
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.json<HotelListResponse>().data[0]?.attributes.name, hostile);
    assert.match(String(response.headers['content-type']), /^application\/json/v);
  });

  // The listing is complete, so a caller never has to ask for the rest of it.
  test('lists hotels newest first, and says there is no more', async () => {
    await tenant('first@example.com', 'Seaview');
    await tenant('second@example.com', 'Hillside');
    await tenant('third@example.com', 'Lakeside');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({ url: '/v1/hotels', headers: { cookie: admin.cookie } });
    const body = response.json<HotelListResponse>();

    assert.deepEqual(body.data.map((hotel) => hotel.attributes.name).toSorted(), [
      'Hillside',
      'Lakeside',
      'Seaview',
    ]);
    assert.equal(body.links.next, null, 'a page that ends the collection MUST say so');
    assert.deepEqual(Object.keys(body).toSorted(), ['data', 'links']);
  });

  // Rows written in one statement share `created_at` to the millisecond, so the
  // ordering among them falls to the id tiebreak — which is random. Every
  // assertion about order below sets the column rather than trusting the clock.
  const seedHotels = async (count: number, from = 0) => {
    const owners = await app.db
      .insert(users)
      .values(
        Array.from({ length: count }, (_, index) => ({
          email: `owner${from + index}@example.com`,
          name: `Owner ${from + index}`,
          passwordHash: 'not-a-real-hash',
        })),
      )
      .returning({ id: users.id });

    await app.db.insert(hotels).values(
      owners.map((owner, index) => ({
        name: `Hotel ${from + index}`,
        ownerId: owner.id,
        createdAt: new Date(Date.UTC(2026, 0, 1 + from + index)),
      })),
    );
  };

  // A cursor holds a position, not a count of skipped rows, so a page follows
  // the link the one before it carried.
  test('pages through every hotel exactly once, newest first', async () => {
    const admin = await loginAsAdmin(app);
    await seedHotels(7);

    const seen: string[] = [];
    let url: string | null = '/v1/hotels?page%5Bsize%5D=3';
    let pages = 0;

    while (url !== null) {
      // oxlint-disable-next-line no-await-in-loop -- each page names the next
      const page: LightMyRequestResponse = await app.inject({
        url,
        headers: { cookie: admin.cookie },
      });
      const body = page.json<HotelListResponse>();

      seen.push(...body.data.map((hotel) => hotel.attributes.name));
      url = body.links.next;
      pages += 1;
    }

    assert.equal(pages, 3, '7 rows at 3 a page');
    assert.deepEqual(seen, [
      'Hotel 6',
      'Hotel 5',
      'Hotel 4',
      'Hotel 3',
      'Hotel 2',
      'Hotel 1',
      'Hotel 0',
    ]);
  });

  // The failure a cursor exists to prevent: with an offset, a row inserted above
  // the reader shifts everything after it and one row is served twice.
  test('a row inserted between two pages neither duplicates nor skips one', async () => {
    const admin = await loginAsAdmin(app);
    await seedHotels(4);

    const first = await app.inject({
      url: '/v1/hotels?page%5Bsize%5D=2',
      headers: { cookie: admin.cookie },
    });
    const firstBody = first.json<HotelListResponse>();

    await seedHotels(1, 100);

    const second = await app.inject({
      url: firstBody.links.next ?? '',
      headers: { cookie: admin.cookie },
    });
    const seen = [
      ...firstBody.data.map((hotel) => hotel.attributes.name),
      ...second.json<HotelListResponse>().data.map((hotel) => hotel.attributes.name),
    ];

    assert.equal(new Set(seen).size, seen.length, 'no row is served twice');
    assert.deepEqual(seen, ['Hotel 3', 'Hotel 2', 'Hotel 1', 'Hotel 0']);
  });

  test('a cursor this API did not issue is refused', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/hotels?page%5Bcursor%5D=not-a-cursor',
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 400);
    assert.equal(response.json<ErrorResponse>().errors[0]?.code, 'ERR_INVALID_CURSOR');
  });

  test('a page larger than the maximum is refused, not clamped', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/hotels?page%5Bsize%5D=101',
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 400);
  });

  // The schema is strict, so a paging parameter is refused rather than ignored:
  // a caller sending one is working from a contract this no longer has.
  for (const query of ['limit=1', 'cursor=abc', 'offset=1', 'sort=name', 'page%5Bnumber%5D=2']) {
    test(`?${query} is refused, not quietly ignored`, async () => {
      const admin = await loginAsAdmin(app);

      const response = await app.inject({
        url: `/v1/hotels?${query}`,
        headers: { cookie: admin.cookie },
      });

      assert.equal(response.statusCode, 400);
    });
  }

  test('reads any hotel by id', async () => {
    const owner = await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: `/v1/hotels/${owner.hotelId}`,
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json<HotelResponse>().data.attributes.name, 'Seaview');
  });

  // The listing is what the admin table renders, so every row MUST carry the
  // owner it displays — once the table asks for it.
  test('every listed hotel embeds its owner under include=owner', async () => {
    const owner = await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/hotels?include=owner',
      headers: { cookie: admin.cookie },
    });
    const body = response.json<HotelListResponse>();
    const [listed] = body.data;
    const [included] = body.included ?? [];

    assert.deepEqual(
      { id: included?.id, email: included?.attributes.email, role: included?.attributes.role },
      { id: owner.userId, email: 'first@example.com', role: 'user' },
    );
    assert.equal(
      listed?.relationships.owner.data.id,
      owner.userId,
      'the listing MUST carry the owner linkage too',
    );
    assert.ok(!response.payload.includes('passwordHash'), 'the listing MUST NOT leak the hash');
  });

  // The default listing does the hotels query alone: no include, no join.
  test('the listing embeds nothing without the include', async () => {
    const owner = await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({ url: '/v1/hotels', headers: { cookie: admin.cookie } });
    const body = response.json<HotelListResponse>();

    assert.equal(body.data[0]?.relationships.owner.data.id, owner.userId);
    assert.equal(body.included, undefined);
  });

  // A reassignment changes the owner the response names, so the answer MUST be
  // read back rather than assembled from the row that was written.
  test('reassigning a hotel answers with the new ownerId, and the include reads the owner back', async () => {
    const first = await tenant('first@example.com', 'Seaview');
    const second = await loginAs(app, 'second@example.com');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/hotels/${first.hotelId}`,
      headers: jsonHeaders(admin),
      payload: hotelDocument({ name: 'Seaview', ownerId: second.userId }, first.hotelId),
    });

    const listed = await app.inject({
      url: `/v1/hotels/${first.hotelId}?include=owner`,
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json<HotelResponse>().data.relationships.owner.data.id, second.userId);

    const [owner] = listed.json<HotelResponse>().included ?? [];

    assert.deepEqual(
      { id: owner?.id, email: owner?.attributes.email },
      { id: second.userId, email: 'second@example.com' },
    );
  });

  // A PATCH is a partial update: a document naming only the relationship
  // reassigns the owner and MUST leave every attribute as it was.
  test('reassigning without naming the name leaves the name alone', async () => {
    const first = await tenant('first@example.com', 'Seaview');
    const second = await loginAs(app, 'second@example.com');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/hotels/${first.hotelId}`,
      headers: jsonHeaders(admin),
      payload: hotelDocument({ ownerId: second.userId }, first.hotelId),
    });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(
      {
        owner: response.json<HotelResponse>().data.relationships.owner.data.id,
        name: response.json<HotelResponse>().data.attributes.name,
      },
      { owner: second.userId, name: 'Seaview' },
    );
  });

  // The other half of the same rule: partial does not mean empty. A document
  // carrying neither an attribute nor a relationship names no edit at all.
  test('an edit naming neither an attribute nor a relationship is refused', async () => {
    const first = await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/hotels/${first.hotelId}`,
      headers: jsonHeaders(admin),
      payload: hotelDocument({}, first.hotelId),
    });

    assert.equal(response.statusCode, 400);
  });

  test('renames a hotel it does not own', async () => {
    const owner = await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/hotels/${owner.hotelId}`,
      headers: jsonHeaders(admin),
      payload: hotelDocument({ name: 'Renamed by the operator' }, owner.hotelId),
    });

    const asOwner = await readOwnHotel(app, owner);

    assert.equal(response.statusCode, 200);
    assert.equal(asOwner.json<HotelResponse>().data.attributes.name, 'Renamed by the operator');
  });

  test('deletes a hotel, freeing its owner', async () => {
    const owner = await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'DELETE',
      url: `/v1/hotels/${owner.hotelId}`,
      headers: authHeaders(admin),
    });

    const stillThere = await app.db.select().from(users);

    assert.equal(response.statusCode, 204);
    assert.equal(stillThere.length, 2, 'the owner and the admin MUST both survive');
  });

  test('404s for a hotel that does not exist', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/hotels/00000000-0000-4000-8000-000000000000',
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 404);
    assert.equal(response.json<ErrorResponse>().errors[0]?.detail, 'Hotel not found');
  });

  test('400s for an id that is not a uuid', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/hotels/not-a-uuid',
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 400);
  });

  // The only hotels route with no hotel in the path, so the only one still
  // needing an explicit role check.
  test('an ordinary account cannot list every hotel', async () => {
    const owner = await tenant('first@example.com', 'Seaview');

    const response = await app.inject({ url: '/v1/hotels', headers: { cookie: owner.cookie } });

    assert.equal(response.statusCode, 403);
  });

  test('an anonymous caller is refused with 401, not 403', async () => {
    const responses = await Promise.all([
      app.inject({ url: '/v1/hotels' }),
      app.inject({ url: '/v1/hotels/00000000-0000-4000-8000-000000000000' }),
    ]);

    assert.deepEqual(
      responses.map((response) => response.statusCode),
      [401, 401],
    );
  });

  test('an admin mutation still needs a csrf token', async () => {
    const owner = await tenant('first@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      method: 'DELETE',
      url: `/v1/hotels/${owner.hotelId}`,
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 403);
  });
});

describe('filtering the hotel listing', () => {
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

  const seedHotelsNamed = async (names: string[]) => {
    const owners = await app.db
      .insert(users)
      .values(
        names.map((_, index) => ({
          email: `owner${index}@example.com`,
          name: `Owner ${index}`,
          passwordHash: 'not-a-real-hash',
        })),
      )
      .returning({ id: users.id });

    await app.db.insert(hotels).values(
      names.map((name, index) => ({
        name,
        ownerId: owners[index]?.id ?? '',
        createdAt: new Date(Date.UTC(2026, 0, 1 + index)),
      })),
    );
  };

  test('matches a hotel name anywhere in it, ignoring case', async () => {
    const admin = await loginAsAdmin(app);
    await seedHotelsNamed(['Seaview', 'Lakeside', 'The Grand Seaview']);

    const response = await app.inject({
      url: '/v1/hotels?filter%5Bname%5D=seaview',
      headers: { cookie: admin.cookie },
    });

    assert.deepEqual(
      response
        .json<HotelListResponse>()
        .data.map((hotel) => hotel.attributes.name)
        .toSorted(),
      ['Seaview', 'The Grand Seaview'],
    );
  });

  // The owner is a relationship, not a column of this table, so there is no
  // filter for it — see spec 0020.
  test('an unknown filter is refused, not quietly ignored', async () => {
    const admin = await loginAsAdmin(app);

    const response = await app.inject({
      url: '/v1/hotels?filter%5Bowner%5D=someone',
      headers: { cookie: admin.cookie },
    });

    assert.equal(response.statusCode, 400);
  });

  test('a filter survives the include and the paging together', async () => {
    const admin = await loginAsAdmin(app);
    await seedHotelsNamed(['Seaview One', 'Seaview Two', 'Lakeside']);

    const first = await app.inject({
      url: '/v1/hotels?include=owner&filter%5Bname%5D=Seaview&page%5Bsize%5D=1',
      headers: { cookie: admin.cookie },
    });
    const firstBody = first.json<HotelListResponse>();
    const second = await app.inject({
      url: firstBody.links.next ?? '',
      headers: { cookie: admin.cookie },
    });
    const secondBody = second.json<HotelListResponse>();

    assert.equal(firstBody.included?.length, 1, 'the include survives into the next page');
    assert.equal(secondBody.included?.length, 1);
    assert.deepEqual(
      [
        ...firstBody.data.map((hotel) => hotel.attributes.name),
        ...secondBody.data.map((hotel) => hotel.attributes.name),
      ],
      ['Seaview Two', 'Seaview One'],
    );
    assert.equal(secondBody.links.next, null);
  });
});
