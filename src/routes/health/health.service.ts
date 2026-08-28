import { sql } from 'drizzle-orm';
import type { Database } from '@api/db/index.js';
import type { RedisClient } from '@api/utils/index.js';

// A readiness check answers quickly or not at all. server.close() waits for
// in-flight requests, so a probe blocked on an unreachable dependency would
// eat into the shutdown budget -- and a prober that times out learns nothing
// the app could not have told it sooner.
const CHECK_TIMEOUT_MS = 2000;

const withTimeout = async (work: Promise<unknown>): Promise<boolean> => {
  // Unref()ed so a pending timer never holds the process open by itself.
  const timeout = new Promise<never>((_resolve, reject) => {
    setTimeout(() => {
      reject(new Error('health check timed out'));
    }, CHECK_TIMEOUT_MS).unref();
  });

  try {
    await Promise.race([work, timeout]);
    return true;
  } catch {
    return false;
  }
};

// The same probe dbPlugin runs at boot: cheap, touches no application table,
// and proves a real round trip rather than that a pool object exists.
export const checkPostgres = async (database: Database): Promise<boolean> =>
  withTimeout(database.execute(sql`select 1`));

export const checkRedis = async (redis: RedisClient): Promise<boolean> => withTimeout(redis.ping());
