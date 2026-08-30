import type { Database } from '@api/db/index.js';
import type { RedisClient } from '@api/utils/index.js';

// A blocked probe eats into server.close()'s shutdown budget.
const CHECK_TIMEOUT_MS = 2000;

// The signal is passed down because the two drivers cancel differently.
const withTimeout = async (run: (signal: AbortSignal) => Promise<unknown>): Promise<boolean> => {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  // MUST both abort and race: racing alone leaves the work running, and aborting
  // alone waits on a cancellation travelling over the same broken connection.
  const deadline = new Promise<never>((_resolve, reject) => {
    // Unref()ed so the timer never holds the process open.
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('health check timed out'));
    }, CHECK_TIMEOUT_MS);
    timer.unref();
  });

  try {
    // Promise.race handles both, so a late rejection is not unhandled.
    await Promise.race([run(controller.signal), deadline]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};

// Issued through `$client`, not database.execute(): only that carries cancel(),
// which is what frees the connection.
export const checkPostgres = async (database: Database): Promise<boolean> =>
  withTimeout(async (signal) => {
    const query = database.$client`select 1`;

    signal.addEventListener(
      'abort',
      () => {
        query.cancel();
      },
      { once: true },
    );

    await query;
  });

// An in-flight PING cannot be cancelled, so the deadline alone bounds this.
export const checkRedis = async (redis: RedisClient): Promise<boolean> =>
  withTimeout(async (signal) => redis.ping(signal));
