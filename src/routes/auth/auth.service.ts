import type { RegisterBody } from './auth.schema.js';
import type { Database } from '@api/db/index.js';
import { type User, users } from '@api/db/schema/index.js';
import { hashPassword, httpError, isConstraintViolation } from '@api/utils/index.js';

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
      throw httpError(409, 'That email address is already registered');
    }

    throw error;
  }
};
