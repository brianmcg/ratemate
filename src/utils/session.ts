import { randomBytes } from 'node:crypto';
import { env } from './env.js';
import type { RedisClient } from './redis.js';

// 32 bytes, so a session id cannot be guessed or enumerated.
const ID_BYTES = 32;

const token = () => randomBytes(ID_BYTES).toString('base64url');

const key = (id: string) => `session:${id}` as const;

export type Session = {
  userId: string;
  csrfToken: string;
};

// The csrf token rides with the session rather than in its own store: it shares
// the session's lifetime exactly, and dies with it on logout.
export const createSession = async (
  redis: RedisClient,
  userId: string,
  ttlSeconds: number = env.SESSION_TTL_S,
): Promise<{ id: string; session: Session }> => {
  const id = token();
  const session: Session = { userId, csrfToken: token() };

  await redis.setWithTtl(key(id), JSON.stringify(session), ttlSeconds);

  return { id, session };
};

// Reading refreshes the expiry, so an active session does not lapse.
//
// A redis failure rejects. It MUST NOT be caught and reported as "no session":
// the rate limiter serves traffic during an outage, but authentication fails
// closed.
export const readSession = async (
  redis: RedisClient,
  id: string,
  ttlSeconds: number = env.SESSION_TTL_S,
): Promise<Session | undefined> => {
  const stored = await redis.getAndRefresh(key(id), ttlSeconds);

  if (stored === undefined) {
    return undefined;
  }

  return JSON.parse(stored) as Session;
};

export const destroySession = async (redis: RedisClient, id: string): Promise<void> => {
  await redis.remove(key(id));
};
