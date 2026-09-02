import { Type } from 'typebox';

// The rule itself, not a named format. `format: 'email'` means whatever the
// validator supplies, and apps/api's routes (ajv), its seed script and
// apps/web's forms (zod) each supply a different one — the same schema then
// accepts different addresses in each. A pattern carries its own meaning, so
// every one of them answers alike.
// Anchored, because JSON Schema's `pattern` searches rather than full-matches.
export const EMAIL_PATTERN =
  /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

// Bounded by apps/api's users.email varchar(256): a longer address would reach
// the column and fail as a driver error rather than as a refusal.
export const EMAIL_MAX_LENGTH = 256;

export const emailSchema = Type.String({
  pattern: EMAIL_PATTERN.source,
  maxLength: EMAIL_MAX_LENGTH,
});
