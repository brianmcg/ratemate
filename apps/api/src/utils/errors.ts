import { STATUS_CODES } from 'node:http';
import createError from '@fastify/error';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { Type } from 'typebox';

// Registered once with addSchema() in buildApp(), which makes every Type.Ref
// below resolve. An unregistered id serializes an empty body rather than raising.
const ERROR_SCHEMA_ID = 'Error';

// Matches what Fastify already returns for validation and not-found errors.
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

// Written out at each route rather than spread in by a helper: a helper would
// assert its own return type, and the response-code check would rest on that.
export const errorResponse = {
  400: Type.Ref(ERROR_SCHEMA_ID, { description: 'The request failed validation.' }),
  401: Type.Ref(ERROR_SCHEMA_ID, {
    description: 'Authentication is required, or the session is no longer valid.',
  }),
  403: Type.Ref(ERROR_SCHEMA_ID, { description: 'Authenticated, but not permitted to do this.' }),
  404: Type.Ref(ERROR_SCHEMA_ID, {
    description: 'No such resource, or none this caller may see.',
  }),
  409: Type.Ref(ERROR_SCHEMA_ID, { description: 'The request conflicts with the current state.' }),
  429: Type.Ref(ERROR_SCHEMA_ID, { description: 'The allowance for this route is spent.' }),
  500: Type.Ref(ERROR_SCHEMA_ID, {
    description:
      'The request failed for a reason the caller is not told. `code` is always `ERR_INTERNAL`.',
  }),
};

// A new error MUST be declared here rather than thrown inline, so this list stays
// the whole vocabulary a client has to understand.
export const AuthenticationRequired = createError(
  'ERR_AUTHENTICATION_REQUIRED',
  'Authentication required',
  401,
);

// One message for a wrong password and an unknown address: naming which half was
// wrong would report whether an address has an account.
export const InvalidCredentials = createError(
  'ERR_INVALID_CREDENTIALS',
  'Email address or password is incorrect',
  401,
);

export const PermissionRequired = createError(
  'ERR_PERMISSION_REQUIRED',
  'You do not have permission to perform this action',
  403,
);

export const AdminCannotOwnHotel = createError(
  'ERR_ADMIN_CANNOT_OWN_HOTEL',
  'An administrator cannot own a hotel',
  403,
);

export const CsrfTokenInvalid = createError(
  'ERR_CSRF_TOKEN_INVALID',
  'Missing or invalid CSRF token',
  403,
);

export const NoHotel = createError('ERR_NO_HOTEL', 'This account has no hotel', 403);

export const InvalidCursor = createError(
  'ERR_INVALID_CURSOR',
  'The cursor is not one this API issued',
  400,
);

export const HotelNotFound = createError('ERR_HOTEL_NOT_FOUND', 'Hotel not found', 404);

export const RoomNotFound = createError('ERR_ROOM_NOT_FOUND', 'Room not found', 404);

export const RouteNotFound = createError('ERR_ROUTE_NOT_FOUND', 'Route %s:%s not found', 404);

export const EmailAlreadyRegistered = createError(
  'ERR_EMAIL_TAKEN',
  'That email address is already registered',
  409,
);

export const HotelAlreadyOwned = createError(
  'ERR_HOTEL_ALREADY_OWNED',
  'This account already has a hotel',
  409,
);

export const RoomNumberTaken = createError(
  'ERR_ROOM_NUMBER_TAKEN',
  'Room number %s already exists in this hotel',
  409,
);

// Raised by the rate-limit plugin, not by this codebase. Without a declared code
// the handler falls back to ERR_INTERNAL, a 5xx code, on a 429.
export const RateLimitExceeded = createError(
  'ERR_RATE_LIMIT_EXCEEDED',
  'Rate limit exceeded, retry in %s',
  429,
);

// The thrown error's own code is part of the failure, so it is withheld too.
const INTERNAL_CODE = 'ERR_INTERNAL';

// A 4xx raised outside this registry, which only a dependency does. Its own code
// would be ERR_INTERNAL otherwise, which a client reads as "the server failed,
// retry" on a status meaning the opposite.
const UNSPECIFIED_CODE = 'ERR_UNSPECIFIED';

const statusText = (statusCode: number) => STATUS_CODES[statusCode] ?? 'Error';

export const errorHandler = (error: FastifyError, request: FastifyRequest, reply: FastifyReply) => {
  const statusCode = error.statusCode ?? 500;

  if (statusCode >= 500) {
    // A 5xx MUST NOT return error.message: for a driver failure it is the failing
    // SQL. This MUST NOT be relaxed in development.
    request.log.error({ err: error }, 'request failed');

    return reply.code(statusCode).send({
      statusCode,
      code: INTERNAL_CODE,
      error: statusText(statusCode),
      message: statusText(statusCode),
      requestId: request.id,
    });
  }

  // A 4xx message describes what the caller sent, so it passes through.
  request.log.info({ err: error }, 'request rejected');

  return reply.code(statusCode).send({
    statusCode,
    // Fastify sets its own code on validation failures.
    code: error.code ?? UNSPECIFIED_CODE,
    error: statusText(statusCode),
    message: error.message,
    requestId: request.id,
  });
};

// Routed through the handler above rather than sending its own body: an unrouted
// url is the one 4xx that would otherwise be logged nowhere.
export const notFoundHandler = (request: FastifyRequest, reply: FastifyReply) =>
  errorHandler(new RouteNotFound(request.method, request.url), request, reply);
