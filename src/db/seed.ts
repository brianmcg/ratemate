import { pathToFileURL } from 'node:url';
import { eq, sql } from 'drizzle-orm';
import { env, hashPassword, logger } from '@api/utils/index.js';
import { createDbClient } from '@api/db/client.js';
import type { Database } from '@api/db/index.js';
import { users } from '@api/db/schema/index.js';

// Idempotent, because setup gets run more than once. An existing admin is left
// exactly as it is: re-running MUST NOT revert a password the operator changed.
//
// There is no HTTP path to this role. Registration always produces 'user'.
export const seedAdmin = async (
  database: Database,
  email: string,
  password: string,
): Promise<void> => {
  // Compared on lower(email), so casing cannot seed a second account.
  const [existing] = await database
    .select()
    .from(users)
    .where(eq(sql`lower(${users.email})`, email.toLowerCase()));

  if (existing) {
    if (existing.role !== 'admin') {
      // Returning quietly would report success while leaving no admin.
      throw new Error(`${email} already exists and is not an admin`);
    }

    logger.info('admin already exists, leaving it unchanged');
    return;
  }

  await database.insert(users).values({
    email,
    passwordHash: await hashPassword(password),
    role: 'admin',
  });

  logger.info('created the admin');
};

const run = async () => {
  // Absent from git. Both live in .env, which is ignored. Checked here rather
  // than in the env schema, so a malformed value cannot stop the API booting
  // over a variable it never reads.
  const email = env.ADMIN_EMAIL ?? '';
  const password = env.ADMIN_PASSWORD ?? '';

  if (email.length === 0 || password.length === 0) {
    throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD MUST both be set and non-empty');
  }

  const { client, db } = createDbClient();

  try {
    await seedAdmin(db, email, password);
  } finally {
    await client.end();
  }
};

// Only when this file is the entry point. A substring match on argv would also
// fire when the test file imports seedAdmin.
const isEntryPoint =
  process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isEntryPoint) {
  try {
    await run();
  } catch (error: unknown) {
    logger.fatal({ err: error }, 'failed to seed the admin');

    // Sets exitCode rather than exiting: an abrupt exit races pino's transport
    // and loses the reason the step failed.
    process.exitCode = 1;
  }
}
