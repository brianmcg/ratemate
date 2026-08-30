import { timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { eq } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AdminRequired, AuthenticationRequired, CsrfTokenInvalid, NoHotel } from './errors.js';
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

// GET, HEAD and OPTIONS change nothing, so they carry no csrf requirement.
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const tokensMatch = (provided: string, expected: string) => {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);

  // Length is checked first: timingSafeEqual throws on a mismatch.
  return left.length === right.length && timingSafeEqual(left, right);
};

// A cross-site caller can read neither the session nor the token, and cannot set
// the header without a preflight. MUST run after `authenticate`, whose session it reads.
export const requireCsrf = async (request: FastifyRequest): Promise<void> => {
  if (SAFE_METHODS.has(request.method)) {
    return;
  }

  const provided = request.headers['x-csrf-token'];

  if (typeof provided !== 'string' || !tokensMatch(provided, request.session.csrfToken)) {
    throw new CsrfTokenInvalid();
  }
};

// Returns the reply rather than discarding it: FastifyReply is thenable.
export const setSessionCookie = (reply: FastifyReply, id: string): FastifyReply =>
  reply.setCookie(SESSION_COOKIE, id, {
    httpOnly: true,
    // Lax, not None: None is blocked by default in Safari, so the app and the API
    // MUST share a registrable domain.
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    // No domain attribute, so the cookie is never sent to a sibling subdomain.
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

// Role and hotel are read from the database on every request, never carried in
// the cookie, so a change to either takes effect at once.
export const authenticate = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const raw = request.cookies[SESSION_COOKIE];

  if (raw === undefined) {
    throw new AuthenticationRequired();
  }

  // A forged or tampered id is rejected here, before redis is touched.
  const unsigned = request.unsignCookie(raw);

  if (!unsigned.valid || unsigned.value === null) {
    throw new AuthenticationRequired();
  }

  // A redis failure rejects rather than reading as "no session": authentication
  // fails closed, and the limiter's skipOnError does NOT extend here.
  const session = await readSession(request.redis, unsigned.value);

  if (!session) {
    throw new AuthenticationRequired();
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
    throw new AuthenticationRequired();
  }

  request.user = user;
  request.session = { id: unsigned.value, csrfToken: session.csrfToken };

  // The redis ttl slides on every read, but Max-Age is absolute and set at login.
  // Without re-issuing, an active user is logged out SESSION_TTL_S after signing in.
  void setSessionCookie(reply, unsigned.value);
};

// A registered account has no hotel until it creates one.
export const requireHotel = async (request: FastifyRequest): Promise<void> => {
  if (request.user.hotelId === null) {
    throw new NoHotel();
  }
};

// Only for the two routes that are not hotel-scoped and so have no resolver.
export const requireAdmin = async (request: FastifyRequest): Promise<void> => {
  if (request.user.role !== 'admin') {
    throw new AdminRequired();
  }
};
