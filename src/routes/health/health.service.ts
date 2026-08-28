import type { Database } from '@api/db/index.js';
import type { RedisClient } from '@api/utils/index.js';

// A readiness check answers quickly or not at all. server.close() waits for
// in-flight requests, so a probe blocked on an unreachable dependency would
// eat into the shutdown budget -- and a prober that times out learns nothing
// the app could not have told it sooner.
const CHECK_TIMEOUT_MS = 2000;

// Races the work against a deadline and cancels the loser. Promise.race alone
// only stops *waiting*: the query keeps running and holds its pooled connection
// for the driver's own timeout while the next probe arrives seconds later. That
// is worst during the dependency outage these checks exist to detect, when the
// pool can least afford it.
//
// The signal is passed down rather than handled here because the two drivers
// cancel differently, and neither is abortable from the outside.
const withTimeout = async (run: (signal: AbortSignal) => Promise<unknown>): Promise<boolean> => {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  // Both abort *and* race. Aborting alone would leave this waiting on a promise
  // that only settles because the cancellation was delivered -- and a
  // cancellation travels over the same connection that is already in trouble,
  // so it is exactly the case that cannot be relied on. Racing alone was the
  // original bug: the probe answered on time and the work ran on. Together the
  // probe always answers within the deadline and still cancels what it dropped.
  const deadline = new Promise<never>((_resolve, reject) => {
    // Unref()ed so a pending timer never holds the process open by itself.
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('health check timed out'));
    }, CHECK_TIMEOUT_MS);
    timer.unref();
  });

  try {
    // Promise.race attaches a handler to both, so a late rejection from the
    // abandoned work is handled and never surfaces as an unhandled rejection.
    await Promise.race([run(controller.signal), deadline]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};

// The same probe dbPlugin runs at boot: cheap, touches no application table,
// and proves a real round trip rather than that a pool object exists.
//
// Issued through `$client` -- the postgres.js client drizzle wraps -- rather
// than database.execute(), because a postgres.js query has cancel(), which
// sends a real cancellation to the server and frees the connection. Drizzle's
// execute() returns a plain promise with no such handle.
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

// Redis gets the signal too, though it can only decline a command not yet
// written -- RESP has no cancellation, so an in-flight PING runs to completion
// regardless and the deadline above is what actually bounds this. That is
// tolerable here in a way it would not be for postgres: this is one connection
// rather than a pool, so a stuck PING delays the next probe instead of starving
// the requests competing for a pooled connection.
export const checkRedis = async (redis: RedisClient): Promise<boolean> =>
  withTimeout(async (signal) => redis.ping(signal));
