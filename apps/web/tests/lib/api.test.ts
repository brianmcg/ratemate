import { http, HttpResponse } from 'msw';
import { ERROR_CODES } from 'schemas';
import { describe, expect, it } from 'vitest';
import { api, ApiError } from '@/lib/api';
import { mockErrorResponse } from '@tests/msw/handlers';
import { server } from '@tests/msw/server';

// Matches api.ts's own default (VITE_API_URL is unset under Vitest). No version
// segment: a path passed to the client is whole, so the tests spell one.
const baseUrl = 'http://localhost:8080';

// Every failure test below awaits a rejection, asserts it's an ApiError, and
// reads its fields — this is that shared shape, so each test states only what
// makes it distinct.
async function captureApiError(promise: Promise<unknown>): Promise<ApiError> {
  const error: unknown = await promise.catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
}

describe('api client error handling', () => {
  it('rejects with an ApiError carrying the full envelope, requestId included', async () => {
    server.use(
      http.get(`${baseUrl}/v1/probe`, () =>
        mockErrorResponse(404, ERROR_CODES.HOTEL_NOT_FOUND, 'Hotel not found'),
      ),
    );

    const error = await captureApiError(api.get('/v1/probe'));

    expect(error.status).toBe(404);
    expect(error.code).toBe(ERROR_CODES.HOTEL_NOT_FOUND);
    expect(error.message).toBe('Hotel not found');
    expect(error.requestId).toBe('test-request-id');
  });

  // Fastify sets this code itself, outside apps/api's own registry. ApiError.code
  // stays `string` for exactly this reason, so it MUST round-trip with no cast.
  it('carries a Fastify code through unmodified', async () => {
    server.use(
      http.post(`${baseUrl}/v1/probe`, () =>
        mockErrorResponse(400, 'FST_ERR_VALIDATION', 'bad body'),
      ),
    );

    const error = await captureApiError(api.post('/v1/probe', {}));

    expect(error.code).toBe('FST_ERR_VALIDATION');
  });

  it('resolves a 204 with no body and throws nothing', async () => {
    server.use(http.delete(`${baseUrl}/v1/probe`, () => new HttpResponse(null, { status: 204 })));

    await expect(api.delete('/v1/probe', 'csrf-token')).resolves.toBeUndefined();
  });

  // A gateway or proxy failure, not this API: response.json() throws on an
  // HTML body, and that MUST NOT escape request() as a raw SyntaxError.
  it('turns a non-JSON error response into an ApiError, not a thrown SyntaxError', async () => {
    server.use(
      http.get(
        `${baseUrl}/v1/probe`,
        () => new HttpResponse('<html>Bad Gateway</html>', { status: 502 }),
      ),
    );

    const error = await captureApiError(api.get('/v1/probe'));

    expect(error.status).toBe(502);
    expect(error.code).toBe(ERROR_CODES.UNKNOWN);
  });

  // Valid JSON, but not this envelope — code/message read off blind before
  // Task 3, now refused by the shape guard instead.
  it('treats JSON that is not an envelope as an unknown error', async () => {
    server.use(
      http.get(`${baseUrl}/v1/probe`, () =>
        HttpResponse.json({ unrelated: true }, { status: 500 }),
      ),
    );

    const error = await captureApiError(api.get('/v1/probe'));

    expect(error.code).toBe(ERROR_CODES.UNKNOWN);
  });

  // A 2xx whose body cannot be read is a failure, never a value: returning
  // `undefined as T` would be a quieter defect than the SyntaxError it replaces.
  it('rejects a 2xx with an unparseable body rather than resolving undefined', async () => {
    server.use(
      http.get(`${baseUrl}/v1/probe`, () => new HttpResponse('not json', { status: 200 })),
    );

    const error = await captureApiError(api.get('/v1/probe'));

    expect(error.status).toBe(200);
    expect(error.code).toBe(ERROR_CODES.UNKNOWN);
  });
});
