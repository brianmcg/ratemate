import { eq, sql } from 'drizzle-orm';
import type { LoginBody, RegisterBody } from './auth.schema.js';
import type { Database } from '@api/db/index.js';
import { type User, users } from '@api/db/schema/index.js';
import {
  EmailAlreadyRegistered,
  hashPassword,
  InvalidCredentials,
  isConstraintViolation,
  verifyDummy,
  verifyPassword,
} from '@api/utils/index.js';

// Matched by name, so another constraint on users is not reported as a
// duplicate address.
const EMAIL_CONSTRAINT = 'users_email_lower_unique';

// Role is not a parameter. There is no code path from HTTP to 'admin'; the
// column's default and the seed script are the only two writers.
export const registerUser = async (database: Database, body: RegisterBody): Promise<User> => {
  const passwordHash = await hashPassword(body.password);

  try {
    const [user] = await database
      .insert(users)
      .values({ email: body.email, passwordHash })
      .returning();

    if (!user) {
      throw new Error('Failed to create user');
    }

    return user;
  } catch (error: unknown) {
    // Enforced by the index rather than a prior select: a check-then-insert
    // races another registration between the two statements.
    if (isConstraintViolation(error, 'uniqueViolation', EMAIL_CONSTRAINT)) {
      throw new EmailAlreadyRegistered();
    }

    throw error;
  }
};

export const authenticateUser = async (database: Database, body: LoginBody): Promise<User> => {
  // Compared on lower(email), so the functional index is used and casing does
  // not change who logs in.
  const [user] = await database
    .select()
    .from(users)
    .where(eq(sql`lower(${users.email})`, body.email.toLowerCase()));

  if (!user) {
    // Spends comparable work, so an unknown address is not the faster answer.
    await verifyDummy();
    throw new InvalidCredentials();
  }

  if (!(await verifyPassword(user.passwordHash, body.password))) {
    throw new InvalidCredentials();
  }

  return user;
};
