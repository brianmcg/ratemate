import { STATUS_CODES } from 'node:http';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

// One shape for every error the API returns, whatever produced it: a thrown
// route error, a schema validation failure, an unrouted URL, or an unhandled
// exception from a driver. Matches the shape Fastify already uses for
// validation and not-found, so this standardises on the framework's convention
// rather than inventing a fourth.
//
// requestId is the same value the logs carry as reqId, so an error a user
// reports can be traced to the line that recorded it.
export const errorResponseSchema = z.object({
  statusCode: z.number().int(),
  error: z.string(),
  message: z.string(),
  requestId: z.string(),
});

// Errors a route raises deliberately. Carrying statusCode is how Fastify
// recognises an error as an HTTP status rather than a crash, so these reach
// the handler below already knowing what they are.
export const httpError = (statusCode: number, message: string): FastifyError => {
  const error = new Error(message) as FastifyError;
  error.statusCode = statusCode;
  return error;
};

const statusText = (statusCode: number) => STATUS_CODES[statusCode] ?? 'Error';

export const errorHandler = (error: FastifyError, request: FastifyRequest, reply: FastifyReply) => {
  const statusCode = error.statusCode ?? 500;

  if (statusCode >= 500) {
    // Logged in full, answered with nothing. Fastify's default hands the
    // caller error.message, which for a driver failure is the failing SQL --
    // table and column names included. That is the server's business, and the
    // log already has it along with the stack and the reqId.
    //
    // Deliberately not relaxed in development: an environment-dependent
    // response is one more way for dev and production to disagree, and the
    // detail is a log line away either way.
    request.log.error({ err: error }, 'request failed');

    return reply.code(statusCode).send({
      statusCode,
      error: statusText(statusCode),
      message: statusText(statusCode),
      requestId: request.id,
    });
  }

  // 4xx messages describe what the caller sent, not how the server works --
  // a validation error naming the offending field is the point of returning
  // one -- so these pass through.
  request.log.info({ err: error }, 'request rejected');

  return reply.code(statusCode).send({
    statusCode,
    error: statusText(statusCode),
    message: error.message,
    requestId: request.id,
  });
};

export const notFoundHandler = (request: FastifyRequest, reply: FastifyReply) =>
  reply.code(404).send({
    statusCode: 404,
    error: statusText(404),
    message: `Route ${request.method}:${request.url} not found`,
    requestId: request.id,
  });
