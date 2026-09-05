import { http, HttpResponse, type HttpHandler } from 'msw';
import { ERROR_CODES, type ErrorDocument, PAGE_SIZE_MAX } from 'schemas';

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

// One page of a collection, built the way `apps/api` builds one. Every fixture
// answering a collection MUST come through here.
//
// The throw is the point. A fixture that answered a whole collection in one
// page passed while the real client, reading `links.next`, saw only the first —
// which is how a picker that stopped at 25 accounts shipped with a test
// claiming it reached 120. `apps/api` caps a page at PAGE_SIZE_MAX, so a
// fixture that exceeds it is describing a response that cannot happen. See
// spec 0021.
export function collectionDocument(
  data: object[],
  { self, included = [], next = null }: { self: string; included?: object[]; next?: string | null },
) {
  if (data.length > PAGE_SIZE_MAX) {
    throw new Error(
      `a page of ${data.length} exceeds PAGE_SIZE_MAX (${PAGE_SIZE_MAX}); apps/api cannot answer one, so neither may a fixture — slice it and mint a links.next`,
    );
  }

  return { data, ...(included.length > 0 && { included }), links: { self, next } };
}
