import { type Static, Type } from 'typebox';
import { type Account, ACCOUNT_TYPE, accountResourceSchema } from './account.js';
import {
  collectionLinksSchema,
  linkageSchema,
  pageQueryProperties,
  textFilterSchema,
  relationshipSchema,
  requestIdSchema,
  requestTypeSchema,
  selfLinkSchema,
} from './document.js';

export const HOTEL_TYPE = 'hotels';

// Everything a hotel read may expand. `owner` is the only one, so the schema
// says so and any other value is a 400 rather than a word quietly ignored.
export const HOTEL_INCLUDES = ['owner'] as const;

const includeQueryProperty = {
  include: Type.Optional(
    Type.Enum(HOTEL_INCLUDES, {
      description:
        'Expand the named relation. Without it the response names the owner by linkage alone.',
    }),
  ),
};

// What a single hotel read accepts. Strict: a hotel id belongs in the path,
// where it is authorized, so one here is a 400 — and a single resource has no
// page, so a `page` member here is one too.
export const hotelQuerySchema = Type.Object(includeQueryProperty, {
  additionalProperties: false,
});

// Every filter this collection offers. The owner is not among them: filtering a
// hotel by its owner's name would filter on a joined table, which this does not
// do — see spec 0020.
export const hotelFilterQueryProperties = {
  'filter[name]': textFilterSchema('name'),
};

// The collection additionally pages and filters. `sort` is deliberately absent,
// so `?sort=` is a 400 rather than a parameter answered as though it had been
// honoured: the ordering is fixed at `(created_at, id)`, which is what a cursor
// encodes. An unknown `filter[…]` is a 400 for the same reason.
export const hotelCollectionQuerySchema = Type.Object(
  { ...includeQueryProperty, ...pageQueryProperties, ...hotelFilterQueryProperties },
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
    links: collectionLinksSchema,
  },
  {
    description:
      'One page of hotels, newest first, with each distinct owner included once when the read asked for one.',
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

// Everything a write may set on a hotel itself. The owner is a relationship,
// not an attribute, so it is not here.
export const hotelWriteAttributesSchema = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 256, pattern: String.raw`\S` }),
  },
  { additionalProperties: false },
);

// The owner relationship is read only for a caller with MANAGE_ANY_HOTEL — see
// apps/api's hotels.routes.ts. A caller without it sending one is refused, not
// ignored.
export const hotelCreateDocumentSchema = Type.Object(
  {
    data: Type.Object(
      {
        type: requestTypeSchema,
        id: Type.Optional(requestIdSchema),
        attributes: hotelWriteAttributesSchema,
        relationships: Type.Optional(
          Type.Object({ owner: linkageSchema(ACCOUNT_TYPE) }, { additionalProperties: false }),
        ),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);

// `id` is required, and MUST name the resource the path addresses: the
// specification says a PATCH document carries `type` and `id`, and a server
// answers 409 when either disagrees with the endpoint.
//
// `attributes` is optional, because a PATCH is a partial update: a document
// carrying only `relationships` reassigns the owner and leaves the name alone.
// The `anyOf` is what keeps an empty edit out — the document MUST carry at
// least one attribute or relationship, which is `minProperties: 1` expressed
// across two members rather than within one.
export const hotelUpdateDocumentSchema = Type.Object(
  {
    data: Type.Object(
      {
        type: requestTypeSchema,
        id: requestIdSchema,
        attributes: Type.Optional(hotelWriteAttributesSchema),
        relationships: Type.Optional(
          Type.Object({ owner: linkageSchema(ACCOUNT_TYPE) }, { additionalProperties: false }),
        ),
      },
      {
        additionalProperties: false,
        anyOf: [{ required: ['attributes'] }, { required: ['relationships'] }],
      },
    ),
  },
  { additionalProperties: false },
);

// What both the owner's and the operator's forms hold, flat, either side of the
// wire. `apps/web` builds this and `apps/api`'s service consumes it; the
// document is what travels between them.
export type HotelBody = Static<typeof hotelWriteAttributesSchema> & { ownerId?: string };

// What a PATCH may carry: any part of a hotel, and at least one of them. The
// schema enforces the "at least one" rule, which TypeScript cannot express —
// so this type alone does not carry it, exactly as `UserUpdateBody` does not
// carry its own `minProperties`.
export type HotelPatch = Partial<HotelBody>;

export type HotelCreateDocument = Static<typeof hotelCreateDocumentSchema>;

export type HotelUpdateDocument = Static<typeof hotelUpdateDocumentSchema>;
