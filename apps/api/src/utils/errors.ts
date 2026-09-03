import { STATUS_CODES } from 'node:http';
import createError from '@fastify/error';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { Type } from 'typebox';
import {
  ERROR_CODES,
  ERROR_SCHEMA_ID,
  type ErrorDocument,
  type ErrorObject,
  errorDocumentSchema,
} from 'schemas';

// The document and its registration id are shared — apps/web reads the same
// shape rather than a hand-copied one. Re-exported so a route file continues
// to import it from here rather than reaching into `schemas` for wiring that
// is only ever used inside this app.
export { errorDocumentSchema };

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

// A new error MUST be declared here rather than thrown inline, and its code MUST
// come from ERROR_CODES in `schemas` rather than a literal, so that file stays
// the whole vocabulary a client has to understand.
export const AuthenticationRequired = createError(
  ERROR_CODES.AUTHENTICATION_REQUIRED,
  'Authentication required',
  401,
);

// One message for a wrong password and an unknown address: naming which half was
// wrong would report whether an address has an account.
export const InvalidCredentials = createError(
  ERROR_CODES.INVALID_CREDENTIALS,
  'Email address or password is incorrect',
  401,
);

export const PermissionRequired = createError(
  ERROR_CODES.PERMISSION_REQUIRED,
  'You do not have permission to perform this action',
  403,
);

export const OwnerRequired = createError(
  ERROR_CODES.OWNER_REQUIRED,
  'An owner relationship is required when creating a hotel as an administrator',
  400,
);

export const CsrfTokenInvalid = createError(
  ERROR_CODES.CSRF_TOKEN_INVALID,
  'Missing or invalid CSRF token',
  403,
);

export const NoHotel = createError(ERROR_CODES.NO_HOTEL, 'This account has no hotel', 403);

export const HotelNotFound = createError(ERROR_CODES.HOTEL_NOT_FOUND, 'Hotel not found', 404);

export const UserNotFound = createError(ERROR_CODES.USER_NOT_FOUND, 'User not found', 404);

export const RouteNotFound = createError(ERROR_CODES.ROUTE_NOT_FOUND, 'Route %s:%s not found', 404);

export const EmailAlreadyRegistered = createError(
  ERROR_CODES.EMAIL_TAKEN,
  'That email address is already registered',
  409,
);

export const HotelAlreadyOwned = createError(
  ERROR_CODES.HOTEL_ALREADY_OWNED,
  'This account already has a hotel',
  409,
);

// A cursor is client input, so a malformed one is refused rather than seeked
// with. 400: it is the request that is wrong, not the state it names.
export const InvalidCursor = createError(
  ERROR_CODES.INVALID_CURSOR,
  'That page cursor is not one this API issued',
  400,
);

// Its own code, not InvalidCursor's: the cursor is well-formed, and it is the
// filters around it that changed. A client restarts paging rather than
// re-reading the same one.
export const CursorStale = createError(
  ERROR_CODES.CURSOR_STALE,
  'That page cursor belongs to a different set of filters',
  400,
);

// The three identity rules a write document MUST satisfy. Each is a refusal the
// specification names, and none is a validation failure: the schema accepts the
// document, and the endpoint it was sent to is what makes it wrong.
// Names the type the collection IS made of, never the one the caller sent: that
// text is theirs, and the rule against echoing it holds here as anywhere.
export const ResourceTypeMismatch = createError(
  ERROR_CODES.RESOURCE_TYPE_MISMATCH,
  'This collection is made of %s resources',
  409,
);

export const ResourceIdMismatch = createError(
  ERROR_CODES.RESOURCE_ID_MISMATCH,
  'The document names a different resource than the path does',
  409,
);

export const ClientIdUnsupported = createError(
  ERROR_CODES.CLIENT_ID_UNSUPPORTED,
  'The server assigns ids; a create MUST NOT carry one',
  403,
);

// Raised by the rate-limit plugin, not by this codebase. Without a declared code
// the handler falls back to ERR_INTERNAL, a 5xx code, on a 429.
export const RateLimitExceeded = createError(
  ERROR_CODES.RATE_LIMIT_EXCEEDED,
  'Rate limit exceeded, retry in %s',
  429,
);

const statusText = (statusCode: number) => STATUS_CODES[statusCode] ?? 'Error';

// Where the failure is. A missing property is named because the schema's own
// `required` list is what names it; a rejected extra key is not, because that
// text is the caller's and would reach a frontend that may render it. An
// unknown key therefore locates nothing.
const sourceOf = (error: FastifyError): ErrorObject['source'] => {
  const [failure] = error.validation ?? [];

  if (failure === undefined) {
    return undefined;
  }

  const missing = failure.params.missingProperty;
  const path =
    typeof missing === 'string' ? `${failure.instancePath}/${missing}` : failure.instancePath;

  if (path === '') {
    return undefined;
  }

  switch (error.validationContext) {
    case 'body':
      return { pointer: path };
    case 'querystring':
      return { parameter: path.slice(1) };
    case 'headers':
      return { header: path.slice(1) };
    default:
      return undefined;
  }
};

// `status` is a string and `id` the request id, both as the specification
// defines them. `title` is stable per status; `detail` carries the occurrence.
const errorDocument = (
  statusCode: number,
  code: string,
  detail: string,
  requestId: string,
  source?: ErrorObject['source'],
): ErrorDocument => ({
  errors: [
    {
      id: requestId,
      status: String(statusCode),
      code,
      title: statusText(statusCode),
      detail,
      ...(source && { source }),
    },
  ],
});

export const errorHandler = (error: FastifyError, request: FastifyRequest, reply: FastifyReply) => {
  const statusCode = error.statusCode ?? 500;

  if (statusCode >= 500) {
    // A 5xx MUST NOT return error.message: for a driver failure it is the failing
    // SQL. This MUST NOT be relaxed in development.
    request.log.error({ err: error }, 'request failed');

    return reply
      .code(statusCode)
      .send(errorDocument(statusCode, ERROR_CODES.INTERNAL, statusText(statusCode), request.id));
  }

  // A 4xx message describes what the caller sent, so it passes through.
  request.log.info({ err: error }, 'request rejected');

  return reply.code(statusCode).send(
    errorDocument(
      statusCode,
      // Fastify sets its own code on validation failures.
      error.code ?? ERROR_CODES.UNSPECIFIED,
      error.message,
      request.id,
      sourceOf(error),
    ),
  );
};

// Routed through the handler above rather than sending its own body: an unrouted
// url is the one 4xx that would otherwise be logged nowhere.
export const notFoundHandler = (request: FastifyRequest, reply: FastifyReply) =>
  errorHandler(new RouteNotFound(request.method, request.url), request, reply);
