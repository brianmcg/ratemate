import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import { openapiOptions } from '@api/openapi.js';

export const DOCS_PREFIX = '/docs';

type DocsOptions = { enabled: boolean };

// Wrapped with fastify-plugin so the generator registers on the root instance.
// It collects a route as that route registers, so it MUST precede them all and
// MUST NOT sit in a child scope.
//
// Disabled means unregistered, not forbidden: a 403 would report that a
// document exists, and an absent path reports nothing.
export const docsPlugin = fp(async (fastify: FastifyInstance, options: DocsOptions) => {
  if (!options.enabled) {
    return;
  }

  // A page issues several requests to render, and reading the documentation
  // MUST NOT spend a caller's allowance.
  fastify.addHook('onRoute', (route) => {
    if (route.url.startsWith(DOCS_PREFIX)) {
      route.config = { ...route.config, rateLimit: false };
    }
  });

  await fastify.register(import('@fastify/swagger'), openapiOptions);

  // The UI loads same-origin files, which `default-src 'self'` already allows,
  // so relaxing helmet's policy here would widen it for nothing.
  await fastify.register(import('@fastify/swagger-ui'), { routePrefix: DOCS_PREFIX });
});
