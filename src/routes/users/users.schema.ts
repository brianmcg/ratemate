import { type Static, Type } from 'typebox';
import { pageResponseSchema } from '@api/utils/index.js';

// Never the password hash. Stated here so the shape an operator sees is
// declared in one place.
export const accountSchema = Type.Object({
  id: Type.String({ format: 'uuid' }),
  email: Type.String(),
  role: Type.String(),
  hotelId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
  createdAt: Type.String({ format: 'date-time' }),
  updatedAt: Type.String({ format: 'date-time' }),
});

export const accountListResponseSchema = pageResponseSchema(accountSchema);

export type AccountSummary = {
  id: string;
  email: string;
  role: string;
  // eslint-disable-next-line @typescript-eslint/no-restricted-types -- drizzle returns null for a nullable column
  hotelId: string | null;
  createdAt: Date;
  updatedAt: Date;
};

// Beside the schema it satisfies, so the two cannot drift.
//
// The return type is the schema's own. Serialization coerces rather than
// checks, so a null would be written as 0 or an empty string. This annotation
// is what refuses one.
export const toAccountResponse = (account: AccountSummary): Static<typeof accountSchema> => ({
  ...account,
  createdAt: account.createdAt.toISOString(),
  updatedAt: account.updatedAt.toISOString(),
});
