// Postgres error codes, matched so a service can answer 4xx instead of 500.
const constraintCodes = {
  uniqueViolation: '23505',
  foreignKeyViolation: '23503',
  // Raised instead of 23503 when the foreign key is declared ON DELETE
  // RESTRICT, which checks immediately rather than at the end of the statement.
  restrictViolation: '23001',
} as const;

export type ConstraintViolation = keyof typeof constraintCodes;

// The constraint name is matched too, so a second constraint on the same table
// is not reported as the one the caller was warned about.
export const isConstraintViolation = (
  error: unknown,
  violation: ConstraintViolation,
  constraintName: string,
) => {
  // Drizzle wraps the PostgresError, which carries the code, under `cause`.
  const candidates = error instanceof Error ? [error.cause, error] : [error];

  return candidates.some((candidate) => {
    const fields = candidate as Record<string, unknown> | undefined;

    return (
      fields?.code === constraintCodes[violation] && fields?.constraint_name === constraintName
    );
  });
};
