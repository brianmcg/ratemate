import { type Static, Type } from 'typebox';
import {
  collectionLinksSchema,
  pageQueryProperties,
  textFilterSchema,
  requestIdSchema,
  requestTypeSchema,
  selfLinkSchema,
} from './document.js';
import { emailSchema } from './email.js';
import { roleSchema } from './roles.js';

// The `type` every account resource carries, and what a hotel's owner
// relationship points at. One spelling, so linkage and resource cannot disagree.
export const ACCOUNT_TYPE = 'users';

// Never the password hash. `id` is not here: a resource object carries its own
// identity, and JSON:API says attributes MUST NOT repeat it.
export const accountAttributesSchema = Type.Object({
  email: Type.String(),
  name: Type.String(),
  role: roleSchema,
  createdAt: Type.String({ format: 'date-time' }),
  updatedAt: Type.String({ format: 'date-time' }),
});

export const accountResourceSchema = Type.Object(
  {
    type: Type.Literal(ACCOUNT_TYPE),
    id: Type.String({ format: 'uuid' }),
    attributes: accountAttributesSchema,
    links: selfLinkSchema,
  },
  { description: 'An account. The password hash is never on the wire.' },
);

export const accountDocumentSchema = Type.Object(
  { data: accountResourceSchema },
  { description: 'One account. The password hash is never on the wire.' },
);

export const accountCollectionDocumentSchema = Type.Object(
  { data: Type.Array(accountResourceSchema), links: collectionLinksSchema },
  { description: 'One page of accounts, newest first.' },
);

// One search over every column the screen shows, not one filter per column: the
// table offers a single box, and a row it should find may match on any of them.
// The three predicates are therefore **ORed**, where an ordinary pair of filters
// would be ANDed. The server owns which columns those are — a client naming them
// would be validating an arbitrary field list for no gain. See spec 0020.
export const accountFilterQueryProperties = {
  'filter[q]': textFilterSchema('name, email address or role'),
  // A predicate over the relationship, not over an attribute: the resource
  // carries no such field. JSON:API leaves the `filter` family entirely to the
  // server, so this is ours to define. Unset means unrestricted, which is what
  // the users table asks for. See spec 0021.
  'filter[unassigned]': Type.Optional(
    Type.Boolean({
      description:
        'Restrict to accounts that own no hotel — the ones a hotel may still be assigned to.',
    }),
  ),
};

// `sort` is deliberately absent, so `?sort=` is a 400 rather than a parameter
// answered as though it had been honoured. An unknown `filter[…]` is too.
export const accountCollectionQuerySchema = Type.Object(
  { ...pageQueryProperties, ...accountFilterQueryProperties },
  { additionalProperties: false },
);

export type AccountResource = Static<typeof accountResourceSchema>;

export type AccountDocument = Static<typeof accountDocumentSchema>;

export type AccountCollectionDocument = Static<typeof accountCollectionDocumentSchema>;

// The account flattened back out of a resource object: identity and attributes
// in one object. This is what apps/web's components hold, and it is derived from
// the attributes schema rather than restated, so the two cannot drift.
export type Account = { id: string } & Static<typeof accountAttributesSchema>;

// What the operator's create form sends. Strict, so a caller cannot smuggle a
// field past it; `role` is the one only an admin may set.
export const userCreateAttributesSchema = Type.Object(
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
export const userUpdateAttributesSchema = Type.Object(
  {
    email: Type.Optional(emailSchema),
    name: Type.Optional(Type.String({ minLength: 1, maxLength: 256, pattern: String.raw`\S` })),
    password: Type.Optional(Type.String({ minLength: 8, maxLength: 200 })),
    role: Type.Optional(roleSchema),
  },
  { additionalProperties: false, minProperties: 1 },
);

export const userCreateDocumentSchema = Type.Object(
  {
    data: Type.Object(
      {
        type: requestTypeSchema,
        id: Type.Optional(requestIdSchema),
        attributes: userCreateAttributesSchema,
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);

// `id` is required, and MUST name the account the path addresses.
export const userUpdateDocumentSchema = Type.Object(
  {
    data: Type.Object(
      {
        type: requestTypeSchema,
        id: requestIdSchema,
        attributes: userUpdateAttributesSchema,
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);

// The forms' own shapes, flat either side of the wire. The document is what
// travels between them.
export type UserCreateBody = Static<typeof userCreateAttributesSchema>;
export type UserUpdateBody = Static<typeof userUpdateAttributesSchema>;

export type UserCreateDocument = Static<typeof userCreateDocumentSchema>;
export type UserUpdateDocument = Static<typeof userUpdateDocumentSchema>;
