import { Type } from 'typebox';

// The rule a person's name and a hotel's name share: 1-256 characters, not all
// whitespace. `apps/api`'s account and hotel writes both declare exactly this,
// and `apps/web`'s register, admin-user and admin-hotel forms all validate a
// name box against it — one rule, so a bound changed here cannot drift between
// what a form accepts and what a write is answered 400 to.
export const NAME_MIN_LENGTH = 1;

// Bounded by apps/api's own varchar(256) name columns: a longer value would
// reach the column and fail as a driver error rather than as a refusal.
export const NAME_MAX_LENGTH = 256;

// `pattern` refuses an all-whitespace name, which is all a schema can do; the
// service that receives one still trims it itself.
export const NAME_PATTERN = /\S/;

export const nameSchema = Type.String({
  minLength: NAME_MIN_LENGTH,
  maxLength: NAME_MAX_LENGTH,
  pattern: NAME_PATTERN.source,
});
