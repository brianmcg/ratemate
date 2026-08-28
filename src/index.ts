import { buildApp } from '@api/app.js';
import { env, logger } from '@api/utils/index.js';

const start = async () => {
  const server = await buildApp();

  const shutdown = async (signal: string) => {
    server.log.info({ signal }, 'received signal, closing server');

    // Bounded. server.close() waits for in-flight requests to finish and for
    // every plugin's onClose hook, so a request that never completes or a
    // connection that will not drain would otherwise hang here until the
    // orchestrator gives up and sends SIGKILL -- losing the graceful shutdown
    // this handler exists to provide, at the moment it is most needed.
    // unref() so the timer itself never holds the process open.
    const forceExit = setTimeout(() => {
      server.log.error({ timeoutMs: env.SHUTDOWN_TIMEOUT_MS }, 'shutdown timed out, forcing exit');
      // eslint-disable-next-line unicorn/no-process-exit -- the graceful path has already failed; this is the fallback that stops the process hanging
      process.exit(1);
    }, env.SHUTDOWN_TIMEOUT_MS);
    forceExit.unref();

    await server.close();
    clearTimeout(forceExit);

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
  await server.listen({ host: env.HOST, port: env.PORT });
};

try {
  await start();
} catch (error: unknown) {
  logger.fatal({ err: error }, 'failed to start server');

  // Set first, and not only inside the flush callback below: when pino-pretty
  // is running as a worker thread that callback never fires, so an exit code
  // set only there leaves a failed boot reporting success. This way the
  // process reports failure whichever way it ends.
  process.exitCode = 1;

  // Exits rather than falling off the end, because a failure part-way through
  // boot can leave a connection open and the process alive. Flushed first: the
  // line is written by that worker in development, and process.exit() is
  // abrupt enough to drop it.
  logger.flush(() => {
    // eslint-disable-next-line unicorn/no-process-exit -- reports the failure to whatever supervises the process, rather than crashing with a raw stack
    process.exit(1);
  });
}
