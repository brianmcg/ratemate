import { hash, verify } from '@node-rs/argon2';

// Spent when the email is unknown, so a caller cannot tell a missing account
// from a wrong password by how long the answer takes. Hashing costs what
// verifying costs, because verify recomputes the same derivation.
const DUMMY_PASSWORD = 'the login path MUST cost the same either way';

export const hashPassword = async (password: string): Promise<string> => hash(password);

// A stored hash that will not parse MUST fail the login rather than reach the
// error handler as a 500.
export const verifyPassword = async (storedHash: string, password: string): Promise<boolean> => {
  try {
    return await verify(storedHash, password);
  } catch {
    return false;
  }
};

export const verifyDummy = async (): Promise<void> => {
  await hash(DUMMY_PASSWORD);
};
