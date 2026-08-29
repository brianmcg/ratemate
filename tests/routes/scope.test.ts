/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { hotelScopeParametersSchema, resolveHotelScope } from '@api/routes/scope.js';
import type { AppInstance } from '@api/app.js';
import { createHotel, loginAs, loginAsAdmin, resetState, startTestApp } from '@tests/helpers.js';
import { authenticate } from '@api/utils/index.js';

// The single place that decides which hotel a request may touch. Exercised here
// through a probe route, so every branch is proven before any real route is
// mounted on it.
describe('hotel scope resolution', () => {
  let app: AppInstance;

  before(async () => {
    app = await startTestApp();

    // The probe mounts in a child plugin carrying the zod compilers, exactly as
    // hotelRoutes now does, because hotelScopeParametersSchema is still zod.
    // Task 4 converts that schema and deletes this wrapper.
    await app.register(async (instance) => {
      instance.setValidatorCompiler(validatorCompiler);
      instance.setSerializerCompiler(serializerCompiler);

      instance.get(
        '/probe/:hotelId',
        { preHandler: authenticate, schema: { params: hotelScopeParametersSchema } },
        async (request) => ({ hotelId: await resolveHotelScope(request) }),
      );
    });
  });

  beforeEach(async () => {
    await resetState(app);
  });

  after(async () => {
    await app.close();
  });

  const probe = async (hotelId: string, cookie?: string) =>
    app.inject({ url: `/probe/${hotelId}`, headers: cookie === undefined ? {} : { cookie } });

  const withHotel = async (email: string, name: string) => {
    const auth = await loginAs(app, email);
    const hotel = await createHotel(app, auth, name);

    return { ...auth, hotelId: hotel.id };
  };

  test('me resolves to the caller own hotel', async () => {
    const owner = await withHotel('owner@example.com', 'Seaview');

    const response = await probe('me', owner.cookie);

    assert.equal(response.statusCode, 200);
    assert.equal(response.json<{ hotelId: string }>().hotelId, owner.hotelId);
  });

  test('me is refused when the account has no hotel', async () => {
    const auth = await loginAs(app, 'nohotel@example.com');

    const response = await probe('me', auth.cookie);

    assert.equal(response.statusCode, 403);
  });

  // The admin owns no hotel, so `me` means nothing for them.
  test('me is refused for the admin, who has none either', async () => {
    const admin = await loginAsAdmin(app);

    const response = await probe('me', admin.cookie);

    assert.equal(response.statusCode, 403);
  });

  test('an owner may name their own hotel by id', async () => {
    const owner = await withHotel('owner@example.com', 'Seaview');

    const response = await probe(owner.hotelId, owner.cookie);

    assert.equal(response.statusCode, 200);
    assert.equal(response.json<{ hotelId: string }>().hotelId, owner.hotelId);
  });

  // This is the terminal deny. No branch matches, so the resolver falls through
  // to the throw. If that throw is ever removed, this is the test that fails.
  test('an owner naming another hotel falls through to the deny', async () => {
    const mine = await withHotel('first@example.com', 'Seaview');
    const theirs = await withHotel('second@example.com', 'Hillside');

    const response = await probe(theirs.hotelId, mine.cookie);

    assert.equal(response.statusCode, 404, 'MUST be 404: existence is not disclosed');
  });

  test('the admin may name any hotel', async () => {
    const owner = await withHotel('owner@example.com', 'Seaview');
    const admin = await loginAsAdmin(app);

    const response = await probe(owner.hotelId, admin.cookie);

    assert.equal(response.statusCode, 200);
    assert.equal(response.json<{ hotelId: string }>().hotelId, owner.hotelId);
  });

  // Without this an unknown hotel would scope to nothing, and a listing would
  // read as "no rooms" rather than "no hotel".
  test('the admin naming a hotel that does not exist is refused', async () => {
    const admin = await loginAsAdmin(app);

    const response = await probe('00000000-0000-4000-8000-000000000000', admin.cookie);

    assert.equal(response.statusCode, 404);
  });

  test('a segment that is neither me nor a uuid is rejected by the schema', async () => {
    const owner = await withHotel('owner@example.com', 'Seaview');

    const response = await probe('not-a-uuid', owner.cookie);

    assert.equal(response.statusCode, 400);
  });

  test('an anonymous caller is refused before scope is considered', async () => {
    const response = await probe('me');

    assert.equal(response.statusCode, 401);
  });
});
