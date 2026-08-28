import fastify from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { dbPlugin } from '@api/db';
import { roomRoutes, testRoutes } from '@api/routes';
import { env, logger, rateLimitPlugin, redisPlugin } from '@api/utils';

const API_VERSION = 'v1';

export const main = async () => {
  const server = fastify({
    bodyLimit: 1_000_000,
    trustProxy: env.TRUST_PROXY,
  });

  server.setValidatorCompiler(validatorCompiler);
  server.setSerializerCompiler(serializerCompiler);

  server.register(dbPlugin);
  server.register(redisPlugin);
  // After redisPlugin: the limiter counts in the connection that plugin decorates.
  server.register(rateLimitPlugin);

  // Helmet's defaults, unmodified. On JSON responses several of them are inert
  // (a CSP constrains nothing in a payload the browser never renders), but they
  // cost nothing and start working the moment anything here serves HTML. The
  // ones doing real work today are X-Content-Type-Options, which stops a
  // response being sniffed as something executable, and HSTS once TLS
  // terminates at the app rather than at a load balancer that already sets it.
  //
  // Cross-Origin-Resource-Policy: same-origin does not fight the CORS
  // allowlist below -- it governs no-cors loads, such as another site pulling
  // an endpoint in through a <script> tag, while a browser fetch() is still
  // decided by CORS.
  //
  // Revisit when adding API docs: Swagger UI is real HTML and the default CSP
  // will block its inline styles and scripts until configured.
  server.register(import('@fastify/helmet'));
  server.register(import('@fastify/cors'), {
    maxAge: 600,
    origin: env.CORS_ORIGINS,
    credentials: true,
  });

  // Routes
  server.register(testRoutes, {
    prefix: `/${API_VERSION}/test`,
  });

  server.register(roomRoutes, {
    prefix: `/${API_VERSION}/rooms`,
  });

  const shutdown = async (signal: string) => {
    logger.info('SHUTDOWN', `Received ${signal}, closing server`);
    await server.close();
    // eslint-disable-next-line unicorn/no-process-exit -- graceful shutdown after server.close() has resolved, not CLI-style abrupt exit
    process.exit(0);
  };

  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });

  // Awaited rather than given a callback, so a boot failure (an unreachable
  // database, a port already bound) rejects this promise and is reported once,
  // by the handler below, instead of throwing inside a callback where it
  // escapes as an uncaught exception.
  const address = await server.listen({ host: env.HOST, port: env.PORT });

  logger.info('INIT', `Server listening at ${address}`);

  return server;
};

// eslint-disable-next-line unicorn/prefer-top-level-await, unicorn/no-top-level-side-effects -- entry point runs under CommonJS, which has no top-level await
main().catch((error: unknown) => {
  logger.error('INIT', `Failed to start server: ${String(error)}`);
  // eslint-disable-next-line unicorn/no-process-exit -- reports the failure to whatever supervises the process, rather than crashing with a raw stack
  process.exit(1);
});
