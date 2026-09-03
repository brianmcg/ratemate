import { http, HttpResponse } from 'msw';
import { ERROR_CODES } from 'schemas';
import { describe, expect, it } from 'vitest';
import { api, ApiError } from '@/lib/api';
import { mockErrorResponse } from '@tests/msw/handlers';
import { server } from '@tests/msw/server';

// Matches api.ts's own default (VITE_API_URL is unset under Vitest).
const baseUrl = 'http://localhost:8080/v1';

describe('api client error handling', () => {
  it('rejects with an ApiError carrying the full envelope, requestId included', async () => {
    server.use(
      http.get(`${baseUrl}/probe`, () =>
        mockErrorResponse(404, ERROR_CODES.HOTEL_NOT_FOUND, 'Hotel not found'),
      ),
    );

    const error: unknown = await api.get('/probe').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    const apiError = error as ApiError;
    expect(apiError.status).toBe(404);
    expect(apiError.code).toBe(ERROR_CODES.HOTEL_NOT_FOUND);
    expect(apiError.message).toBe('Hotel not found');
    expect(apiError.requestId).toBe('test-request-id');
  });

  // Fastify sets this code itself, outside apps/api's own registry. ApiError.code
  // stays `string` for exactly this reason, so it MUST round-trip with no cast.
  it('carries a Fastify code through unmodified', async () => {
    server.use(
      http.post(`${baseUrl}/probe`, () => mockErrorResponse(400, 'FST_ERR_VALIDATION', 'bad body')),
    );

    const error: unknown = await api.post('/probe', {}).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe('FST_ERR_VALIDATION');
  });

  it('resolves a 204 with no body and throws nothing', async () => {
    server.use(http.delete(`${baseUrl}/probe`, () => new HttpResponse(null, { status: 204 })));

    await expect(api.delete('/probe', 'csrf-token')).resolves.toBeUndefined();
  });
});
