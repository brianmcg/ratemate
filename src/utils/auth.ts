import { timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { httpError } from './errors.js';
import { env } from './env.js';
import { readSession } from './session.js';
import { users } from '@api/db/schema/index.js';

export const SESSION_COOKIE = 'sid';

export type AuthenticatedUser = {
  id: string;
  email: string;
  role: string;
  // eslint-disable-next-line @typescript-eslint/no-restricted-types -- drizzle returns null for a nullable column; mapping it to undefined would only move the check
  hotelId: string | null;
};

// Returns the reply rather than discarding it: FastifyReply is thenable, so a
// bare call reads as a floating promise.
// GET, HEAD and OPTIONS change nothing, so they carry no csrf requirement.
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const tokensMatch = (provided: string, expected: string) => {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);

  // Length is checked first: timingSafeEqual throws on a mismatch.
  return left.length === right.length && timingSafeEqual(left, right);
};

// A synchroniser token, held with the session and echoed in a header. A
// cross-site caller can read neither, and cannot set a custom header without a
// preflight the CORS allowlist refuses.
//
// MUST run after `authenticate`: it reads the session that hook loads.
export const requireCsrf = async (request: FastifyRequest): Promise<void> => {
  if (SAFE_METHODS.has(request.method)) {
    return;
  }

  const provided = request.headers['x-csrf-token'];

  if (typeof provided !== 'string' || !tokensMatch(provided, request.session.csrfToken)) {
    throw httpError(403, 'Missing or invalid CSRF token');
  }
};

export const setSessionCookie = (reply: FastifyReply, id: string): FastifyReply =>
  reply.setCookie(SESSION_COOKIE, id, {
    httpOnly: true,
    // Lax, not None: the app and the API MUST share a registrable domain.
    // Cross-site would need None, which Safari blocks by default.
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    // No domain attribute, so the cookie stays host-only and is never sent to
    // a sibling subdomain.
    path: '/',
    signed: true,
    maxAge: env.SESSION_TTL_S,
  });

export const clearSessionCookie = (reply: FastifyReply): FastifyReply =>
  reply.clearCookie(SESSION_COOKIE, { path: '/' });

export type RequestSession = {
  id: string;
  csrfToken: string;
};

// Read fresh from the database on every request, not carried in the cookie. A
// role or hotel change therefore takes effect at once, which is the property a
// signed token cannot offer.
export const authenticate = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const raw = request.cookies[SESSION_COOKIE];

  if (raw === undefined) {
    throw httpError(401, 'Authentication required');
  }

  // A forged or tampered id is rejected here, before redis is touched.
  const unsigned = request.unsignCookie(raw);

  if (!unsigned.valid || unsigned.value === null) {
    throw httpError(401, 'Authentication required');
  }

  // A redis failure rejects rather than reading as "no session". Authentication
  // fails closed; the rate limiter's skipOnError does NOT extend here.
  const session = await readSession(request.redis, unsigned.value);

  if (!session) {
    throw httpError(401, 'Authentication required');
  }

  const [user] = await request.db
    .select({
      id: users.id,
      email: users.email,
      role: users.role,
      hotelId: users.hotelId,
    })
    .from(users)
    .where(eq(users.id, session.userId));

  // A session can outlive the account it names.
  if (!user) {
    throw httpError(401, 'Authentication required');
  }

  request.user = user;
  request.session = { id: unsigned.value, csrfToken: session.csrfToken };

  // The redis ttl slides on every read, but the cookie's Max-Age is absolute
  // and set only at login. Without re-issuing it here, a user active every day
  // would still be logged out exactly SESSION_TTL_S after signing in, while
  // their session was alive in redis. Both now express the same idle timeout.
  void setSessionCookie(reply, unsigned.value);
};

// A registered account has no hotel until it creates one.
export const requireHotel = async (request: FastifyRequest): Promise<void> => {
  if (request.user.hotelId === null) {
    throw httpError(403, 'This account has no hotel');
  }
};

// Registered once on the /v1/admin plugin, never per route.
export const requireAdmin = async (request: FastifyRequest): Promise<void> => {
  if (request.user.role !== 'admin') {
    throw httpError(403, 'Administrator access required');
  }
};

// `user` itself is assigned by the authenticate hook: Fastify 5 does not allow
// decorating a request with a reference-type default.
export const authPlugin = fp(async (fastify: FastifyInstance) => {
  // A getter, so scope can only ever be derived from identity. There is no
  // setter, so no handler can widen its own scope from client input.
  fastify.decorateRequest('hotelId', {
    getter(this: FastifyRequest) {
      const hotelId = this.user?.hotelId;

      if (hotelId === undefined || hotelId === null) {
        // A wiring mistake, not a client error: requireHotel did not run.
        throw new Error('requireHotel MUST run before request.hotelId is read');
      }

      return hotelId;
    },
  });
});
