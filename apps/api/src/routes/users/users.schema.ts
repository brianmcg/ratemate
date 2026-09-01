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

// Strict, like registerBodySchema, plus the one field only an admin may set:
// there is no HTTP path to 'admin' outside this and PATCH /v1/users/{id}.
export const userCreateBodySchema = Type.Object(
  {
    email: Type.String({ format: 'email', maxLength: 256 }),
    name: Type.String({ minLength: 1, maxLength: 256, pattern: String.raw`\S` }),
    password: Type.String({ minLength: 8, maxLength: 200 }),
    role: roleSchema,
  },
  { additionalProperties: false },
);

// Every field optional, but at least one MUST be present — an empty body is a
// no-op the caller almost certainly did not intend.
export const userUpdateBodySchema = Type.Object(
  {
    email: Type.Optional(Type.String({ format: 'email', maxLength: 256 })),
    name: Type.Optional(Type.String({ minLength: 1, maxLength: 256, pattern: String.raw`\S` })),
    password: Type.Optional(Type.String({ minLength: 8, maxLength: 200 })),
    role: Type.Optional(roleSchema),
  },
  { additionalProperties: false, minProperties: 1 },
);

export const userParametersSchema = Type.Object({
  userId: Type.String({ format: 'uuid' }),
});

export type UserCreateBody = Static<typeof userCreateBodySchema>;
export type UserUpdateBody = Static<typeof userUpdateBodySchema>;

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
