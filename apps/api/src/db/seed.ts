import { pathToFileURL } from 'node:url';
import { eq, sql } from 'drizzle-orm';
import { Value } from 'typebox/value';
import { EMAIL_MAX_LENGTH, emailSchema, type Role } from 'schemas';
import { env, hashPassword, logger } from '@api/utils/index.js';
import { createDbClient } from '@api/db/client.js';
import type { Database } from '@api/db/index.js';
import { users } from '@api/db/schema/index.js';

// Idempotent: re-running MUST NOT revert a password the operator changed. This
// and the column default are the only writers of a role other than 'user';
// registration is not.
export const seedUser = async (
  database: Database,
  email: string,
  password: string,
  role: Role,
): Promise<void> => {
  // Compared on lower(email), so casing cannot seed a second account.
  const [existing] = await database
    .select()
    .from(users)
    .where(eq(sql`lower(${users.email})`, email.toLowerCase()));

  if (existing) {
    if (existing.role !== role) {
      // Returning quietly would report success while leaving no such user.
      throw new Error(`${email} already exists as '${existing.role}', not '${role}'`);
    }

    logger.info(`user already exists as '${role}', leaving it unchanged`);
    return;
  }

  await database.insert(users).values({
    email,
    name: role.charAt(0).toUpperCase() + role.slice(1),
    passwordHash: await hashPassword(password),
    role,
  });

  logger.info(`created the ${role}`);
};

// Checked here rather than in the env schema, so a value this script alone reads
// cannot stop the API server booting. Only production reaches the throw: every
// other environment carries defaults for all three.
export const seedConfig = (source: {
  USER_EMAIL?: string;
  USER_PASSWORD?: string;
  USER_ROLE?: Role;
}): { email: string; password: string; role: Role } => {
  const { USER_EMAIL: email, USER_PASSWORD: password, USER_ROLE: role } = source;

  // Blank counts as unset: an empty entry in a `.env` file, or a deployment
  // secret that resolved to nothing, MUST NOT seed an account with no address.
  if (!email?.trim() || !password?.trim() || role === undefined) {
    // Names the variables and never their values: this runs where a shell
    // history and a CI log can both see it.
    throw new Error(
      'USER_EMAIL, USER_PASSWORD and USER_ROLE MUST all be set: production carries no defaults for them',
    );
  }

  // The very schema the routes enforce. Reading it here through TypeBox and
  // there through ajv is only safe because the rule is a pattern rather than a
  // format; tests/db/seed.test.ts compares the two to keep it that way.
  if (!Value.Check(emailSchema, email)) {
    // The rule, never the value, for the same reason parseEnv reports one that way.
    throw new Error(
      `USER_EMAIL MUST be an email address of at most ${EMAIL_MAX_LENGTH} characters`,
    );
  }

  return { email, password, role };
};

const run = async () => {
  const { email, password, role } = seedConfig(env);
  const { client, db } = createDbClient();

  try {
    await seedUser(db, email, password, role);
  } finally {
    await client.end();
  }
};

// Only when this file is the entry point. A substring match on argv would also
// fire when the test file imports seedUser.
const isEntryPoint =
  process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isEntryPoint) {
  try {
    await run();
  } catch (error: unknown) {
    logger.fatal({ err: error }, 'failed to seed the user');

    // Sets exitCode rather than exiting: an abrupt exit races pino's transport
    // and loses the reason the step failed.
    process.exitCode = 1;
  }
}
