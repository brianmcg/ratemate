import { http, HttpResponse, type HttpHandler } from 'msw';

// Matches api.ts's own default (VITE_API_URL is unset under Vitest).
const apiUrl = 'http://localhost:8080/v1';

// Add request handlers here as components start asserting against mocked API responses.
export const handlers: HttpHandler[] = [
  // Default: no session. AuthProvider calls this on mount, so any test rendering
  // a component under AuthProvider needs it resolved one way or another; tests
  // for an authenticated state override this with server.use(...).
  http.get(`${apiUrl}/auth/me`, () =>
    HttpResponse.json(
      { code: 'ERR_UNAUTHENTICATED', message: 'Not authenticated' },
      { status: 401 },
    ),
  ),
];
