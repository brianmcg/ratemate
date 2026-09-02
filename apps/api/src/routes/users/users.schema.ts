import { type Static, Type } from 'typebox';
import { accountSchema, type Role, userCreateBodySchema, userUpdateBodySchema } from 'schemas';
import { pageResponseSchema } from '@api/utils/index.js';

export { accountSchema, userCreateBodySchema, userUpdateBodySchema };

export const accountListResponseSchema = pageResponseSchema(accountSchema);

export const userParametersSchema = Type.Object({
  userId: Type.String({ format: 'uuid' }),
});

export type { UserCreateBody, UserUpdateBody } from 'schemas';

export type AccountSummary = {
  id: string;
  email: string;
  name: string;
  role: string;
  // oxlint-disable-next-line typescript/no-restricted-types -- drizzle returns null for a nullable column
  hotelId: string | null;
  createdAt: Date;
  updatedAt: Date;
};

// The annotated return type is load-bearing: serialization coerces rather than
// checks, so a null would be written as 0 or "" instead of failing.
export const toAccountResponse = (account: AccountSummary): Static<typeof accountSchema> => ({
  ...account,
  // AccountSummary.role mirrors Drizzle's plain-string column; users.ts's
  // CHECK constraint is what actually guarantees these two values.
  role: account.role as Role,
  createdAt: account.createdAt.toISOString(),
  updatedAt: account.updatedAt.toISOString(),
});
