import { type Static, Type } from 'typebox';
import { emailSchema } from './email.js';
import type { List } from './list.js';
import { roleSchema } from './roles.js';

// Never the password hash. The admin UI's account list and edit form render
// this directly, alongside apps/api's own /v1/users responses.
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

export type Account = Static<typeof accountSchema>;

// The shape `GET /v1/users` answers with, so a consumer names what it
// receives rather than the schema the API validates against.
export type AccountList = List<typeof accountSchema>;

// What the operator's create form sends. Strict, so a caller cannot smuggle a
// field past it; `role` is the one only an admin may set.
export const userCreateBodySchema = Type.Object(
  {
    email: emailSchema,
    name: Type.String({ minLength: 1, maxLength: 256, pattern: String.raw`\S` }),
    password: Type.String({ minLength: 8, maxLength: 200 }),
    role: roleSchema,
  },
  { additionalProperties: false },
);

// Every field optional, but at least one MUST be present — an empty body is a
// no-op the caller almost certainly did not intend. TypeScript cannot express
// that last rule, so `UserUpdateBody` alone does not carry it.
export const userUpdateBodySchema = Type.Object(
  {
    email: Type.Optional(emailSchema),
    name: Type.Optional(Type.String({ minLength: 1, maxLength: 256, pattern: String.raw`\S` })),
    password: Type.Optional(Type.String({ minLength: 8, maxLength: 200 })),
    role: Type.Optional(roleSchema),
  },
  { additionalProperties: false, minProperties: 1 },
);

export type UserCreateBody = Static<typeof userCreateBodySchema>;
export type UserUpdateBody = Static<typeof userUpdateBodySchema>;
