import { type Static, Type } from 'typebox';
import { type Role, roleSchema } from 'schemas';
import { pageResponseSchema } from '@api/utils/index.js';

// Never the password hash.
export const accountSchema = Type.Object(
  {
    id: Type.String({ format: 'uuid' }),
    email: Type.String(),
    name: Type.String(),
    role: roleSchema,
    hotelId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
    createdAt: Type.String({ format: 'date-time' }),
    updatedAt: Type.String({ format: 'date-time' }),
  },
  { description: 'An account. The password hash is never on the wire.' },
);

export const accountListResponseSchema = pageResponseSchema(accountSchema);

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
