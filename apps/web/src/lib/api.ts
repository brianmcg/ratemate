import createClient from 'openapi-fetch';
import type { paths } from '@/lib/api-types.gen';

// Defaults to apps/api's own default PORT, so this runs with no .env at all —
// matching apps/api's own "everything has a development default" convention.
const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:8080';

// A client branches on `code`, never on `message` — matching apps/api's own rule
// for its error schema. `message` is prose meant for a log line, not the UI.
export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

// Typed against apps/api's own OpenAPI document, not hand-declared shapes —
// see src/lib/api-types.gen.ts and `pnpm run gen:api-types`.
export const apiClient = createClient<paths>({
  baseUrl,
  // The session cookie is httpOnly and cross-port in dev (3000 -> 8080), so it
  // is sent only when this is set explicitly.
  credentials: 'include',
});

// openapi-fetch resolves a failed request as `{ error }` rather than rejecting —
// this is what turns that back into the thrown ApiError the rest of the app expects.
export function raise(status: number, error: { code?: string; message?: string }): never {
  throw new ApiError(status, error.code ?? 'ERR_UNKNOWN', error.message ?? 'Request failed');
}

export type Session = paths['/v1/auth/me']['get']['responses'][200]['content']['application/json'];
