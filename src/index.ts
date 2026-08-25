import fastify from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { middleware } from './modules/middleware';
import { initDb } from '@api/db';
import { roomRoutes, testRoutes } from '@api/routes';
import { env, Logger, Redis } from '@api/utils';

const API_VERSION = 'v1';

export const main = async () => {
  const server = fastify({
    bodyLimit: 1_000_000,
    trustProxy: true,
  });

  server.setValidatorCompiler(validatorCompiler);
  server.setSerializerCompiler(serializerCompiler);

  await initDb();
  await Redis.initialize();

  server.register(middleware);
  server.register(import('@fastify/cors'), {
    maxAge: 600,
    origin: true,
    credentials: true,
  });

  // Routes
  server.register(testRoutes, {
    prefix: `/${API_VERSION}/test`,
  });
  server.register(roomRoutes, {
    prefix: `/${API_VERSION}/rooms`,
  });

  server.listen({ host: env.HOST, port: env.PORT }, (error, address) => {
    if (error) {
      Logger.error('INIT', error.message);
      throw new Error(error.message);
    }

    Logger.info('INIT', `Server listening at ${address}`);
  });

  return server;
};

// eslint-disable-next-line unicorn/prefer-top-level-await, unicorn/no-top-level-side-effects -- entry point runs under CommonJS, which has no top-level await
main();
