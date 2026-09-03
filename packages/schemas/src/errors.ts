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
  // A write whose document names a type the collection is not made of, or an
  // id that is not the resource the path addresses.
  RESOURCE_TYPE_MISMATCH: 'ERR_RESOURCE_TYPE_MISMATCH',
  RESOURCE_ID_MISMATCH: 'ERR_RESOURCE_ID_MISMATCH',
  // A cursor that did not come from this API's own `links.next`. It is client
  // input, so it MUST NOT reach a query.
  INVALID_CURSOR: 'ERR_INVALID_CURSOR',
  // A cursor replayed under filters other than the ones it was minted with. It
  // would seek validly into a different result set, which is a confidently
  // wrong list rather than an error.
  CURSOR_STALE: 'ERR_CURSOR_STALE',
  // The server assigns ids. A create naming its own is refused rather than
  // honoured or quietly ignored.
  CLIENT_ID_UNSUPPORTED: 'ERR_CLIENT_ID_UNSUPPORTED',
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
export const ERROR_SCHEMA_ID = 'ErrorDocument';

// One failure, in JSON:API's terms. A client branches on `code`, never on
// `title` or `detail` — 0018's rule, in the shape 0020 adopted.
export const errorObjectSchema = Type.Object({
  // The specification defines `id` as "a unique identifier for this particular
  // occurrence of the problem", which is exactly what the request id is. It
  // needs no `meta` of its own.
  id: Type.String(),
  // A string, not an integer. The specification says so.
  status: Type.String(),
  // The stable identifier, and deliberately `Type.String()` rather than the
  // ErrorCode union: Fastify and its plugins set their own codes
  // (FST_ERR_VALIDATION, a rate-limiter's own error) that this registry does
  // not own, and a narrower schema would reject a response the API
  // legitimately sends.
  code: Type.String(),
  // MUST NOT change from occurrence to occurrence, so it is the status phrase
  // rather than the thrown message. `code` already carries the specific
  // identity and `detail` the specific prose; a per-code title would be a
  // third vocabulary saying the same thing, free to drift from both.
  title: Type.String(),
  // The per-occurrence explanation. Today's `message`, renamed.
  detail: Type.String(),
  // Where the failure is, in the terms the caller used. Absent unless the
  // failure has a location, which a 5xx never does.
  source: Type.Optional(
    Type.Object({
      // A JSON Pointer into the request document.
      pointer: Type.Optional(Type.String()),
      parameter: Type.Optional(Type.String()),
      header: Type.Optional(Type.String()),
    }),
  ),
});

// `data` and `errors` MUST NOT both appear in one document, so a failure is
// this and only this. `minItems` because a document claiming errors and
// listing none tells a client nothing it can act on.
export const errorDocumentSchema = Type.Object(
  { errors: Type.Array(errorObjectSchema, { minItems: 1 }) },
  { $id: ERROR_SCHEMA_ID },
);

export type ErrorObject = Static<typeof errorObjectSchema>;

export type ErrorDocument = Static<typeof errorDocumentSchema>;
