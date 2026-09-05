import { Type } from 'typebox';
import {
  ACCOUNT_TYPE,
  type AccountCollectionDocument,
  accountCollectionDocumentSchema,
  type AccountDocument,
  accountDocumentSchema,
  type AccountResource,
  accountCollectionQuerySchema,
  accountResourceSchema,
  type Role,
  userCreateDocumentSchema,
  userUpdateDocumentSchema,
} from 'schemas';
import { selfLink } from '@api/utils/index.js';

export {
  accountCollectionDocumentSchema,
  accountCollectionQuerySchema,
  accountDocumentSchema,
  accountResourceSchema,
  userCreateDocumentSchema,
  userUpdateDocumentSchema,
};

export const userParametersSchema = Type.Object({
  userId: Type.String({ format: 'uuid' }),
});

export type { UserCreateBody, UserUpdateBody } from 'schemas';

export type AccountSummary = {
  id: string;
  email: string;
  name: string;
  role: string;
  createdAt: Date;
  updatedAt: Date;
};

// The annotated return type is load-bearing: serialization coerces rather than
// checks, so a null would be written as 0 or "" instead of failing.
export const toAccountResource = (account: AccountSummary): AccountResource => ({
  type: ACCOUNT_TYPE,
  id: account.id,
  attributes: {
    email: account.email,
    name: account.name,
    // AccountSummary.role mirrors Drizzle's plain-string column; users.ts's
    // CHECK constraint is what actually guarantees these two values.
    role: account.role as Role,
    createdAt: account.createdAt.toISOString(),
    updatedAt: account.updatedAt.toISOString(),
  },
  links: { self: selfLink(ACCOUNT_TYPE, account.id) },
});

export const toAccountDocument = (account: AccountSummary): AccountDocument => ({
  data: toAccountResource(account),
});

export const toAccountCollectionDocument = (
  accounts: AccountSummary[],
  links: AccountCollectionDocument['links'],
): AccountCollectionDocument => ({
  data: accounts.map((account) => toAccountResource(account)),
  links,
});
