import { STATUS_CODES } from 'node:http';
import createError from '@fastify/error';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { Type } from 'typebox';

// Registered once with addSchema() in buildApp(), which is what makes every
// Type.Ref below resolve. A route referencing an unregistered id serializes an
// empty body rather than raising.
export const ERROR_SCHEMA_ID = 'Error';

// One shape for every error, matching what Fastify already returns for
// validation and not-found. requestId is the logs' reqId.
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

// Named per status, and written out at each route rather than spread in. A
// helper would have to assert its own return type, and that assertion is the
// only thing the response-code check would then rest on.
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
};

// Every error this API raises deliberately is declared here, with a code.
//
// The code, not the message, is the identifier. Prose gets reworded; a client
// that branches on a sentence breaks when it does. Built with @fastify/error,
// which is what Fastify uses for its own FST_ERR_* codes, so ours travel the
// same path.
//
// A new error MUST be added here rather than thrown inline, so this list stays
// the whole vocabulary a client has to understand.

export const AuthenticationRequired = createError(
  'ERR_AUTHENTICATION_REQUIRED',
  'Authentication required',
  401,
);

// One message for a wrong password and an unknown address alike. Naming which
// half was wrong would report whether an address has an account.
export const InvalidCredentials = createError(
  'ERR_INVALID_CREDENTIALS',
  'Email address or password is incorrect',
  401,
);

export const AdminRequired = createError(
  'ERR_ADMIN_REQUIRED',
  'Administrator access required',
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

// Raised by the rate-limit plugin rather than by this codebase, and declared
// here for the same reason as the rest: a client branches on `code`. Without
// one the handler falls back to ERR_INTERNAL, which reports a server failure on
// a status the caller is meant to read as "slow down and retry". The message is
// the plugin's own, so only the code changes. See src/utils/rate-limit.ts.
export const RateLimitExceeded = createError(
  'ERR_RATE_LIMIT_EXCEEDED',
  'Rate limit exceeded, retry in %s',
  429,
);

// What a 5xx reports. The thrown error's own code is part of the failure and is
// withheld with its message.
const INTERNAL_CODE = 'ERR_INTERNAL';

const statusText = (statusCode: number) => STATUS_CODES[statusCode] ?? 'Error';

export const errorHandler = (error: FastifyError, request: FastifyRequest, reply: FastifyReply) => {
  const statusCode = error.statusCode ?? 500;

  if (statusCode >= 500) {
    // A 5xx MUST NOT return error.message: for a driver failure it is the
    // failing SQL. This MUST NOT be relaxed in development.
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
    // Fastify sets its own code on validation failures; ours come from the
    // registry above. Anything without one is a programming error, not a
    // vocabulary a client should learn.
    code: error.code ?? INTERNAL_CODE,
    error: statusText(statusCode),
    message: error.message,
    requestId: request.id,
  });
};

export const notFoundHandler = (request: FastifyRequest, reply: FastifyReply) =>
  reply.code(404).send({
    statusCode: 404,
    code: 'ERR_ROUTE_NOT_FOUND',
    error: statusText(404),
    message: `Route ${request.method}:${request.url} not found`,
    requestId: request.id,
  });
