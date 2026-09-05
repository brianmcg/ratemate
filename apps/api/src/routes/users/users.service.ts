import { and, desc, eq, ilike, notExists, or, sql, type SQL } from 'drizzle-orm';
import type { AccountSummary, UserCreateBody, UserUpdateBody } from './users.schema.js';
import type { Database } from '@api/db/index.js';
import { hotels, users } from '@api/db/schema/index.js';
import {
  containsPattern,
  type Cursor,
  EmailAlreadyRegistered,
  hashPassword,
  isConstraintViolation,
} from '@api/utils/index.js';

// Matched by name, so another constraint on users is not reported as a
// duplicate address. Mirrors auth.service.ts's own copy of this string.
const EMAIL_CONSTRAINT = 'users_email_lower_unique';

const translateEmailConstraintViolation = (error: unknown): never => {
  if (isConstraintViolation(error, 'uniqueViolation', EMAIL_CONSTRAINT)) {
    throw new EmailAlreadyRegistered();
  }

  throw error;
};

// Selected field by field, never `select()`, so `passwordHash` never leaves
// the database at all — the response schema already keeps it off the wire,
// this is a second layer that keeps it out of the process. Shared by every
// query below that answers with an account, so a write's `.returning()` never
// has to re-read a row a select just wrote.
const accountColumns = {
  id: users.id,
  email: users.email,
  name: users.name,
  role: users.role,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
};

// The same seek as hotels, against this table's own `(created_at, id)` index.
const before = (cursor: Cursor): SQL =>
  sql`(${users.createdAt}, ${users.id}) < (${cursor.createdAt.toISOString()}::timestamptz, ${cursor.id}::uuid)`;

// `limit` is the page size plus one: the extra row is what says whether another
// page exists.
export type AccountFilters = { q?: string; unassigned?: boolean };

// The accounts a hotel may still be assigned to. `NOT EXISTS`, not a left join
// with a null test: it states the question directly and cannot multiply a row,
// so it stays correct without a `DISTINCT` even if a second hotel per owner
// ever became legal. The correlation is on `users.id`, so the subquery is not
// a standalone read of every hotel. See spec 0021.
const ownsNoHotel = (database: Database): SQL =>
  notExists(
    database
      .select({ one: sql`1` })
      .from(hotels)
      .where(eq(hotels.ownerId, users.id)),
  );

// ORed, not ANDed: one box over the table finds a row that matches on any
// column, so a name, an address and a role are three ways for one search to
// hit. `role` is matched as the value it is stored and displayed as — see
// spec 0020 on why the table stopped translating it.
const matchesSearch = (q: string): SQL | undefined =>
  or(
    ilike(users.name, containsPattern(q)),
    ilike(users.email, containsPattern(q)),
    ilike(users.role, containsPattern(q)),
  );

export const findAllUsers = async (
  database: Database,
  page: { limit: number; after?: Cursor },
  filters: AccountFilters = {},
): Promise<AccountSummary[]> =>
  database
    .select(accountColumns)
    .from(users)
    .where(
      and(
        filters.q === undefined ? undefined : matchesSearch(filters.q),
        filters.unassigned ? ownsNoHotel(database) : undefined,
        page.after ? before(page.after) : undefined,
      ),
    )
    .orderBy(desc(users.createdAt), desc(users.id))
    .limit(page.limit);

export const findUserById = async (
  database: Database,
  id: string,
): Promise<AccountSummary | undefined> => {
  const [row] = await database.select(accountColumns).from(users).where(eq(users.id, id));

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
      .returning(accountColumns);

    if (!user) {
      throw new Error('Failed to create user');
    }

    return user;
  } catch (error: unknown) {
    return translateEmailConstraintViolation(error);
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
    const [user] = await database
      .update(users)
      .set(values)
      .where(eq(users.id, id))
      .returning(accountColumns);

    return user;
  } catch (error: unknown) {
    return translateEmailConstraintViolation(error);
  }
};

// Cascades to the account's owned hotel via ON DELETE CASCADE on
// hotels.owner_id — see 0013-admin-foundation's schema flip.
export const deleteUser = async (database: Database, id: string): Promise<boolean> => {
  const deleted = await database.delete(users).where(eq(users.id, id)).returning({ id: users.id });

  return deleted.length > 0;
};
