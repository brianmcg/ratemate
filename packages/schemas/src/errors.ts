import { type Static, Type } from 'typebox';

// The whole vocabulary a client has to understand — apps/api throws one of
// these by name rather than a literal, and apps/web branches on the same
// name rather than a copy of the string. Keyed without the ERR_ prefix,
// since the prefix is what the wire carries, not what a caller spells.
export const ERROR_CODES = {
  AUTHENTICATION_REQUIRED: 'ERR_AUTHENTICATION_REQUIRED',
  INVALID_CREDENTIALS: 'ERR_INVALID_CREDENTIALS',
  PERMISSION_REQUIRED: 'ERR_PERMISSION_REQUIRED',
  OWNER_REQUIRED: 'ERR_OWNER_REQUIRED',
  CSRF_TOKEN_INVALID: 'ERR_CSRF_TOKEN_INVALID',
  NO_HOTEL: 'ERR_NO_HOTEL',
  HOTEL_NOT_FOUND: 'ERR_HOTEL_NOT_FOUND',
  USER_NOT_FOUND: 'ERR_USER_NOT_FOUND',
  ROUTE_NOT_FOUND: 'ERR_ROUTE_NOT_FOUND',
  EMAIL_TAKEN: 'ERR_EMAIL_TAKEN',
  HOTEL_ALREADY_OWNED: 'ERR_HOTEL_ALREADY_OWNED',
  RATE_LIMIT_EXCEEDED: 'ERR_RATE_LIMIT_EXCEEDED',
  // Substituted for a 5xx's own code and message alike: apps/api's own rule is
  // that a driver failure's message is the failing SQL, so its code is withheld
  // with it.
  INTERNAL: 'ERR_INTERNAL',
  // A 4xx raised outside this registry, which only a dependency does. Its own
  // code would otherwise fall back to ERR_INTERNAL, a 5xx code, on a status
  // meaning the opposite.
  UNSPECIFIED: 'ERR_UNSPECIFIED',
  // Never sent by apps/api. apps/web's own sentinel for a response that is not
  // this API answering at all — unparseable, or JSON but not this envelope.
  UNKNOWN: 'ERR_UNKNOWN',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

// The registration id apps/api's buildApp() passes to addSchema(), and what
// every Type.Ref in its per-route response map resolves against. Read from
// here rather than restated, so the schema and its own reference never
// disagree on what to call it.
export const ERROR_SCHEMA_ID = 'Error';

// Matches what Fastify already returns for validation and not-found errors.
// `code` is deliberately `Type.String()`, not the ErrorCode union: Fastify and
// its plugins set their own codes (FST_ERR_VALIDATION, a rate-limiter's own
// error) that this registry does not own, and a narrower schema would reject
// a response the API legitimately sends.
export const errorResponseSchema = Type.Object(
  {
    statusCode: Type.Integer(),
    // The stable identifier. A client branches on this, never on `message`.
    code: Type.String(),
    error: Type.String(),
    message: Type.String(),
    requestId: Type.String(),
  },
  { $id: ERROR_SCHEMA_ID },
);

export type ErrorResponse = Static<typeof errorResponseSchema>;
