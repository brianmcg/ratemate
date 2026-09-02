import { type Static, Type } from 'typebox';
import { emailSchema } from 'schemas';
// Shared with apps/web, which needs the same session shape for its own
// request/response types — see packages/schemas.
export { sessionResponseSchema } from 'schemas';

// Strict, so a caller cannot smuggle a role or a hotel into a new account.
export const registerBodySchema = Type.Object(
  {
    email: emailSchema,
    // `pattern` refuses an all-whitespace name, which is all a schema can do;
    // the service trims. Mirrors hotels.name's own non-blank rule.
    name: Type.String({ minLength: 1, maxLength: 256, pattern: String.raw`\S` }),
    // Length is the whole policy: composition rules buy predictable substitutions
    // rather than entropy.
    password: Type.String({ minLength: 8, maxLength: 200 }),
  },
  { additionalProperties: false },
);

// Looser than registration on purpose: an existing account MUST NOT be locked
// out by a policy that tightens later.
export const loginBodySchema = Type.Object(
  {
    email: Type.String({ maxLength: 256 }),
    password: Type.String({ maxLength: 200 }),
  },
  { additionalProperties: false },
);

export type RegisterBody = Static<typeof registerBodySchema>;
export type LoginBody = Static<typeof loginBodySchema>;
