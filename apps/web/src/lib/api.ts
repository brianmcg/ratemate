import { ERROR_CODES, type ErrorDocument, type ErrorObject } from 'schemas';

// Defaults to apps/api's own default PORT, so this runs with no .env at all —
// matching apps/api's own "everything has a development default" convention.
const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:8080';

// A client branches on `code`, never on `message` — matching apps/api's own rule
// for its error schema. `message` is prose meant for a log line, not the UI.
// `code` is `string`, not `schemas`' `ErrorCode`: Fastify sets its own codes
// (`FST_ERR_VALIDATION`) that apps/api's own registry does not own, and a
// narrower type here would deny a code the wire legitimately carries.
export class ApiError extends Error {
  status: number;
  code: string;
  // Absent when the body was not a well-formed document — nothing apps/api
  // itself ever sends unrequested.
  requestId?: string;
  // Every error the document carried. `code`/`message` above are the first
  // one's, which is the only one apps/api sends today.
  errors: ErrorObject[];

  constructor(
    status: number,
    code: string,
    message: string,
    requestId?: string,
    errors: ErrorObject[] = [],
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.errors = errors;
  }
}

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  csrfToken?: string;
  // A link the API issued already carries the version prefix, so adding one
  // again would ask for /v1/v1/....
  whole?: boolean;
};

// Shape, not schema: one error carrying `code`/`detail` as strings is enough to
// trust the rest of the document. Running the full TypeBox schema here would
// validate a response apps/api already validated on the way out, and would
// reject one that gained a field.
function isErrorDocument(value: unknown): value is ErrorDocument {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { errors?: { code?: unknown; detail?: unknown }[] };
  if (!Array.isArray(candidate.errors)) return false;
  const [first] = candidate.errors;
  return typeof first?.code === 'string' && typeof first.detail === 'string';
}

// JSON has no `undefined`, so a successful parse can never produce it — this
// sentinel is unambiguous. A non-JSON body (an HTML 502, a proxy timeout page)
// MUST NOT throw out of request(): the caller gets an ApiError either way.
async function parseJsonBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.csrfToken !== undefined) headers['X-CSRF-Token'] = options.csrfToken;

  const response = await fetch(
    options.whole === true ? `${baseUrl}${path}` : `${baseUrl}/v1${path}`,
    {
      method: options.method ?? 'GET',
      // The session cookie is httpOnly and cross-port in dev (3000 -> 8080), so it
      // is sent only when this is set explicitly.
      credentials: 'include',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    },
  );

  if (response.status === 204) {
    return undefined as T;
  }

  const data = await parseJsonBody(response);

  if (!response.ok) {
    const errors = isErrorDocument(data) ? data.errors : [];
    const [first] = errors;
    throw new ApiError(
      response.status,
      first?.code ?? ERROR_CODES.UNKNOWN,
      first?.detail ?? 'Request failed',
      first?.id,
      errors,
    );
  }

  // A 2xx whose body did not parse is a failure, not a value: handing the
  // caller `undefined` typed as `T` would be a quieter defect than the
  // SyntaxError it replaces.
  if (data === undefined) {
    throw new ApiError(response.status, ERROR_CODES.UNKNOWN, 'Request failed');
  }

  return data as T;
}

// Callers pass the response shape as T, taken from packages/schemas rather than
// hand-declared. The path string is not checked against apps/api's routes:
// unlike the shape, nothing shares that, so a typo'd or removed path 404s at
// call time rather than failing to compile.
export const api = {
  get: <T>(path: string): Promise<T> => request<T>(path),
  // Follows a link the API issued — `links.next` — rather than a path this app
  // built. It is followed verbatim, which is what lets a cursor stay opaque.
  follow: <T>(link: string): Promise<T> => request<T>(link, { whole: true }),
  post: <T>(path: string, body?: unknown, csrfToken?: string): Promise<T> =>
    request<T>(path, { method: 'POST', body, csrfToken }),
  patch: <T>(path: string, body: unknown, csrfToken: string): Promise<T> =>
    request<T>(path, { method: 'PATCH', body, csrfToken }),
  delete: <T>(path: string, csrfToken: string): Promise<T> =>
    request<T>(path, { method: 'DELETE', csrfToken }),
};
