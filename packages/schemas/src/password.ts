import { Type } from 'typebox';

// Length is the whole policy: composition rules buy predictable substitutions
// rather than entropy. Enforced on create and change; login only checks the
// max — see `loginBodySchema`'s own comment for why.
export const PASSWORD_MIN_LENGTH = 8;

export const PASSWORD_MAX_LENGTH = 200;

export const passwordSchema = Type.String({
  minLength: PASSWORD_MIN_LENGTH,
  maxLength: PASSWORD_MAX_LENGTH,
});
