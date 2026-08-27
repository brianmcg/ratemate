import fastify from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { dbPlugin } from '@api/db';
import { roomRoutes, testRoutes } from '@api/routes';
import { env, Logger, redisPlugin } from '@api/utils';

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
    Logger.info('SHUTDOWN', `Received ${signal}, closing server`);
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

  Logger.info('INIT', `Server listening at ${address}`);

  return server;
};

// eslint-disable-next-line unicorn/prefer-top-level-await, unicorn/no-top-level-side-effects -- entry point runs under CommonJS, which has no top-level await
main().catch((error: unknown) => {
  Logger.error('INIT', `Failed to start server: ${String(error)}`);
  // eslint-disable-next-line unicorn/no-process-exit -- reports the failure to whatever supervises the process, rather than crashing with a raw stack
  process.exit(1);
});
