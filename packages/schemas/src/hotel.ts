import { type Static, Type } from 'typebox';
import { type Account, ACCOUNT_TYPE, accountResourceSchema } from './account.js';
import { relationshipSchema, selfLinkSchema } from './document.js';

export const HOTEL_TYPE = 'hotels';

// Everything a hotel read may expand. `owner` is the only one, so the schema
// says so and any other value is a 400 rather than a word quietly ignored.
export const HOTEL_INCLUDES = ['owner'] as const;

// What the two hotel reads accept. Strict: a hotel id belongs in the path,
// where it is authorized, so one here is a 400.
export const hotelQuerySchema = Type.Object(
  {
    include: Type.Optional(
      Type.Enum(HOTEL_INCLUDES, {
        description:
          'Expand the named relation. Without it the response names the owner by linkage alone.',
      }),
    ),
  },
  { additionalProperties: false },
);

// `ownerId` is not here. JSON:API says a resource object's attributes SHOULD NOT
// carry a foreign key, so the owner's id lives in `relationships.owner.data`,
// which is present whether or not the account itself was included.
export const hotelAttributesSchema = Type.Object({
  name: Type.String(),
  createdAt: Type.String({ format: 'date-time' }),
  updatedAt: Type.String({ format: 'date-time' }),
});

export const hotelResourceSchema = Type.Object(
  {
    type: Type.Literal(HOTEL_TYPE),
    id: Type.String({ format: 'uuid' }),
    attributes: hotelAttributesSchema,
    relationships: Type.Object({ owner: relationshipSchema(ACCOUNT_TYPE) }),
    links: selfLinkSchema,
  },
  { description: 'A hotel, in the one shape both its owner and the operator read.' },
);

// `included` holds each distinct owner once, and only under `?include=owner`.
export const hotelDocumentSchema = Type.Object(
  {
    data: hotelResourceSchema,
    included: Type.Optional(Type.Array(accountResourceSchema)),
  },
  { description: 'One hotel, with its owner included only when the read asked for one.' },
);

export const hotelCollectionDocumentSchema = Type.Object(
  {
    data: Type.Array(hotelResourceSchema),
    included: Type.Optional(Type.Array(accountResourceSchema)),
  },
  {
    description:
      'Every hotel there is, oldest first, with each distinct owner included once when the read asked for one.',
  },
);

export type HotelResource = Static<typeof hotelResourceSchema>;

export type HotelDocument = Static<typeof hotelDocumentSchema>;

export type HotelCollectionDocument = Static<typeof hotelCollectionDocumentSchema>;

// The hotel flattened back out of a document: its own identity and attributes,
// the owner's id read off the linkage, and the account itself only when the
// request included one. This is what apps/web's components hold.
export type Hotel = { id: string; ownerId: string; owner?: Account } & Static<
  typeof hotelAttributesSchema
>;

// What `?include=owner` answers with. A caller that asked for the owner has
// ruled out its absence, so it names this rather than re-checking for one.
export type HotelWithOwner = Hotel & { owner: Account };

// What both the owner's and the operator's forms send. Carries no id: a hotel
// is addressed by the path. `ownerId` is read only for a caller with
// MANAGE_ANY_HOTEL — see apps/api's hotels.routes.ts.
export const hotelBodySchema = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 256, pattern: String.raw`\S` }),
    ownerId: Type.Optional(Type.String({ format: 'uuid' })),
  },
  { additionalProperties: false },
);

export type HotelBody = Static<typeof hotelBodySchema>;
