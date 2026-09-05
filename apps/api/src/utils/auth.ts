import { timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { eq } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { CSRF_HEADER_NAME, type Role } from 'schemas';
import { AuthenticationRequired, CsrfTokenInvalid, PermissionRequired } from './errors.js';
import { env } from './env.js';
import { readSession } from './session.js';
import type { Database } from '@api/db/index.js';
import { hotels, users } from '@api/db/schema/index.js';

export const SESSION_COOKIE = 'sid';

export type AuthenticatedUser = {
  id: string;
  email: string;
  name: string;
  role: string;
  // oxlint-disable-next-line typescript/no-restricted-types -- drizzle returns null for a nullable column; mapping it to undefined would only move the check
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

  const provided = request.headers[CSRF_HEADER_NAME.toLowerCase()];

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

  // Not a column: `hotelId` is the id of the hotel this user owns, if any.
  const [user] = await request.db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
      hotelId: hotels.id,
    })
    .from(users)
    .leftJoin(hotels, eq(hotels.ownerId, users.id))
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

export const MANAGE_ANY_HOTEL = 'manage-any-hotel';
export const MANAGE_ANY_USER = 'manage-any-user';

export type Permission = typeof MANAGE_ANY_HOTEL | typeof MANAGE_ANY_USER;

// What each role can do lives here, as data. No other function in this file
// names a role — a check asks for a permission, never for 'admin' by name.
const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  admin: [MANAGE_ANY_HOTEL, MANAGE_ANY_USER],
  user: [],
};

export const hasPermission = (request: FastifyRequest, permission: Permission): boolean => {
  // AuthenticatedUser.role mirrors Drizzle's plain-string column, not the Role
  // union, so a role the CHECK constraint should have refused fails closed
  // here rather than throwing on a missing lookup.
  const permissions: readonly Permission[] | undefined = (
    ROLE_PERMISSIONS as Record<string, readonly Permission[]>
  )[request.user.role];

  return permissions?.includes(permission) ?? false;
};

export const requirePermission =
  (permission: Permission) =>
  async (request: FastifyRequest): Promise<void> => {
    if (!hasPermission(request, permission)) {
      throw new PermissionRequired();
    }
  };

// Generic scoping primitive for any owned resource: an owner reaches their own
// row for free, and every other caller needs a permission to bypass ownership
// at all. Fetching only on the bypass path means an owner's request costs no
// query here, and a caller granted the bypass gets the row handed back so it
// need not be re-read.
export const resolveScope = async <T>(
  request: FastifyRequest,
  id: string,
  options: {
    ownsById: (user: AuthenticatedUser, id: string) => boolean;
    bypassPermission: Permission;
    lookup: (db: Database, id: string) => Promise<T | undefined>;
    notFound: () => Error;
  },
): Promise<T | undefined> => {
  if (options.ownsById(request.user, id)) {
    return undefined;
  }

  if (hasPermission(request, options.bypassPermission)) {
    const resource = await options.lookup(request.db, id);

    if (!resource) {
      throw options.notFound();
    }

    return resource;
  }

  // Existence is not disclosed, so this is 404 rather than 403.
  throw options.notFound();
};
