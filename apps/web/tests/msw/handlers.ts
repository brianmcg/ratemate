import { http, HttpResponse, type HttpHandler } from 'msw';
import { ERROR_CODES, type ErrorDocument } from 'schemas';

// Matches api.ts's own default (VITE_API_URL is unset under Vitest).
const apiUrl = 'http://localhost:8080/v1';

// Builds a full document rather than the bare `{ code, message }` a test used
// to hand-write: `ErrorDocument` requires `id`/`status`/`title` too, so a
// fixture cannot silently omit a field the client now reads. `code` stays
// `string`, not `ErrorCode` — a Fastify code like `FST_ERR_VALIDATION` is a
// legitimate body and is not in apps/api's own registry either.
export const mockErrorResponse = (status: number, code: string, message: string) => {
  const body: ErrorDocument = {
    errors: [
      {
        id: 'test-request-id',
        status: String(status),
        code,
        title: 'Error',
        detail: message,
      },
    ],
  };
  return HttpResponse.json(body, { status });
};

// Add request handlers here as components start asserting against mocked API responses.
export const handlers: HttpHandler[] = [
  // Default: no session. AuthProvider calls this on mount, so any test rendering
  // a component under AuthProvider needs it resolved one way or another; tests
  // for an authenticated state override this with server.use(...).
  http.get(`${apiUrl}/auth/me`, () =>
    mockErrorResponse(401, ERROR_CODES.AUTHENTICATION_REQUIRED, 'Not authenticated'),
  ),
];
