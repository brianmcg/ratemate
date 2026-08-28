import { buildApp } from '@api/app.js';
import { env, logger } from '@api/utils/index.js';

const start = async () => {
  const server = await buildApp();

  const shutdown = async (signal: string) => {
    server.log.info({ signal }, 'received signal, closing server');

    // This MUST be bounded: server.close() waits for in-flight requests and
    // every onClose hook, so a stuck request hangs the process until SIGKILL.
    const forceExit = setTimeout(() => {
      server.log.error({ timeoutMs: env.SHUTDOWN_TIMEOUT_MS }, 'shutdown timed out, forcing exit');
      // eslint-disable-next-line unicorn/no-process-exit -- the graceful path has already failed
      process.exit(1);
    }, env.SHUTDOWN_TIMEOUT_MS);
    forceExit.unref();

    await server.close();
    clearTimeout(forceExit);

    // eslint-disable-next-line unicorn/no-process-exit -- close() has resolved
    process.exit(0);
  };

  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });

  await server.listen({ host: env.HOST, port: env.PORT });
};

try {
  await start();
} catch (error: unknown) {
  logger.fatal({ err: error }, 'failed to start server');

  // MUST be set outside the flush callback: under pino-pretty's worker thread
  // that callback never fires, and a failed boot would report success.
  process.exitCode = 1;

  // Flushed before exiting, because process.exit() drops the worker's buffer.
  logger.flush(() => {
    // eslint-disable-next-line unicorn/no-process-exit -- boot failed; nothing left to drain
    process.exit(1);
  });
}
