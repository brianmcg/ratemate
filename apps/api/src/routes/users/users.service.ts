import { asc, count, eq } from 'drizzle-orm';
import type { AccountSummary, UserCreateBody, UserUpdateBody } from './users.schema.js';
import type { Database } from '@api/db/index.js';
import { hotels, users } from '@api/db/schema/index.js';
import {
  afterCursor,
  collectPage,
  decodeCursor,
  EmailAlreadyRegistered,
  hashPassword,
  isConstraintViolation,
  type Page,
  type PaginationQuery,
} from '@api/utils/index.js';

// Matched by name, so another constraint on users is not reported as a
// duplicate address. Mirrors auth.service.ts's own copy of this string.
const EMAIL_CONSTRAINT = 'users_email_lower_unique';

// Selected field by field, never `select()`, so a column added later cannot reach
// this response by being forgotten. hotelId is not a column: it's the id of
// the hotel this account owns, if any.
export const findAllUsers = async (
  database: Database,
  { limit, cursor, includeTotal }: PaginationQuery,
): Promise<Page<AccountSummary>> => {
  const seek = afterCursor(users.createdAt, users.id, decodeCursor('users', cursor));

  const rowsQuery = database
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
      hotelId: hotels.id,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
    })
    .from(users)
    .leftJoin(hotels, eq(hotels.ownerId, users.id))
    .where(seek)
    .orderBy(asc(users.createdAt), asc(users.id))
    .limit(limit + 1);

  const totalQuery = includeTotal ? database.select({ value: count() }).from(users) : undefined;

  return collectPage('users', rowsQuery, totalQuery, limit);
};

export const findUserById = async (
  database: Database,
  id: string,
): Promise<AccountSummary | undefined> => {
  const [row] = await database
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
      hotelId: hotels.id,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
    })
    .from(users)
    .leftJoin(hotels, eq(hotels.ownerId, users.id))
    .where(eq(users.id, id));

  return row;
};

// Role is a parameter here, unlike registerUser: this is the one HTTP path
// (with PATCH below) to the 'admin' role, and it is reachable only by an
// existing admin, gated by MANAGE_ANY_USER on the route.
export const createUser = async (
  database: Database,
  body: UserCreateBody,
): Promise<AccountSummary> => {
  const passwordHash = await hashPassword(body.password);

  try {
    const [user] = await database
      .insert(users)
      .values({ email: body.email, name: body.name.trim(), passwordHash, role: body.role })
      .returning();

    if (!user) {
      throw new Error('Failed to create user');
    }

    // A brand-new account owns no hotel yet; no query needed to know that.
    return { ...user, hotelId: null };
  } catch (error: unknown) {
    if (isConstraintViolation(error, 'uniqueViolation', EMAIL_CONSTRAINT)) {
      throw new EmailAlreadyRegistered();
    }

    throw error;
  }
};

export const updateUser = async (
  database: Database,
  id: string,
  body: UserUpdateBody,
): Promise<AccountSummary | undefined> => {
  const values: Partial<{ email: string; name: string; role: string; passwordHash: string }> = {};

  if (body.email !== undefined) {
    values.email = body.email;
  }

  if (body.name !== undefined) {
    values.name = body.name.trim();
  }

  if (body.role !== undefined) {
    values.role = body.role;
  }

  if (body.password !== undefined) {
    values.passwordHash = await hashPassword(body.password);
  }

  try {
    const [user] = await database.update(users).set(values).where(eq(users.id, id)).returning();

    if (!user) {
      return undefined;
    }

    return findUserById(database, user.id);
  } catch (error: unknown) {
    if (isConstraintViolation(error, 'uniqueViolation', EMAIL_CONSTRAINT)) {
      throw new EmailAlreadyRegistered();
    }

    throw error;
  }
};

// Cascades to the account's owned hotel via ON DELETE CASCADE on
// hotels.owner_id — see 0013-admin-foundation's schema flip.
export const deleteUser = async (database: Database, id: string): Promise<boolean> => {
  const deleted = await database.delete(users).where(eq(users.id, id)).returning({ id: users.id });

  return deleted.length > 0;
};
