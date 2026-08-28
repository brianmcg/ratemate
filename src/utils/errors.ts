import { STATUS_CODES } from 'node:http';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

// One shape for every error, matching what Fastify already returns for
// validation and not-found. requestId is the logs' reqId.
export const errorResponseSchema = z.object({
  statusCode: z.number().int(),
  error: z.string(),
  message: z.string(),
  requestId: z.string(),
});

// Deliberate errors MUST be raised through this: statusCode is how Fastify
// tells an HTTP status from a crash.
export const httpError = (statusCode: number, message: string): FastifyError => {
  const error = new Error(message) as FastifyError;
  error.statusCode = statusCode;
  return error;
};

const statusText = (statusCode: number) => STATUS_CODES[statusCode] ?? 'Error';

export const errorHandler = (error: FastifyError, request: FastifyRequest, reply: FastifyReply) => {
  const statusCode = error.statusCode ?? 500;

  if (statusCode >= 500) {
    // A 5xx MUST NOT return error.message: for a driver failure it is the
    // failing SQL. This MUST NOT be relaxed in development.
    request.log.error({ err: error }, 'request failed');

    return reply.code(statusCode).send({
      statusCode,
      error: statusText(statusCode),
      message: statusText(statusCode),
      requestId: request.id,
    });
  }

  // A 4xx message describes what the caller sent, so it passes through.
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
