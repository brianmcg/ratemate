import { Type } from 'typebox';

// Relative, so it stays correct behind whatever host serves the API. JSON:API
// resolves a relative link against the document's own base URL.
export const selfLinkSchema = Type.Object({ self: Type.String() });

// A relationship names the related resource's identity and where to read it.
// `data` is the linkage a client resolves against `included`; `related` is the
// route that answers with that resource on its own.
export const relationshipSchema = <T extends string>(type: T) =>
  Type.Object({
    data: Type.Object({
      type: Type.Literal(type),
      id: Type.String({ format: 'uuid' }),
    }),
    links: Type.Object({ related: Type.String() }),
  });

// What a request sends for a relationship: linkage, and nothing else. A
// response's relationship also carries `links`, which a client has no business
// sending back. The related `type` is a literal, so a wrong one is a 400 —
// the specification's 409 rule is about the primary data's type, not this.
export const linkageSchema = <T extends string>(type: T) =>
  Type.Object(
    {
      data: Type.Object(
        { type: Type.Literal(type), id: Type.String({ format: 'uuid' }) },
        { additionalProperties: false },
      ),
    },
    { additionalProperties: false },
  );

// A request's `type` is deliberately a plain string rather than a literal: the
// specification answers a wrong one with 409, and a literal would make it a 400
// from validation before a handler could tell the two apart. `id` is declared
// only so that refusing a client-generated one is the specified 403 rather than
// a 400 from a strict schema.
export const requestTypeSchema = Type.String();

export const requestIdSchema = Type.String();

// A collection's own links. `next` is `null` on the last page rather than
// absent, so a client reads "there is no more" instead of "the server said
// nothing about it".
export const collectionLinksSchema = Type.Object({
  self: Type.String(),
  next: Type.Union([Type.String(), Type.Null()]),
});

export const PAGE_SIZE_DEFAULT = 25;

export const PAGE_SIZE_MAX = 100;

// JSON:API reserves the `page` family and leaves its members to the server.
// These are cursor members: there is no page number, because a cursor holds a
// position rather than a count of the rows it skipped.
//
// The names carry their brackets literally. Fastify's query parser does not
// expand `page[size]` into a nested object, so this is what a schema has to
// declare — and it keeps every accepted parameter enumerated, which is what
// makes an unexpected one a 400.
export const pageQueryProperties = {
  'page[size]': Type.Optional(
    Type.Integer({
      minimum: 1,
      maximum: PAGE_SIZE_MAX,
      default: PAGE_SIZE_DEFAULT,
      description: 'Rows per page. A larger value is refused rather than quietly clamped.',
    }),
  ),
  'page[cursor]': Type.Optional(
    Type.String({
      description:
        'Opaque. Follow `links.next` rather than constructing one; a cursor MUST NOT be parsed.',
    }),
  ),
};

// Free text a caller typed, matched case-insensitively as "contains". The
// length cap is the column's, so a filter cannot be longer than anything it
// could match.
export const textFilterSchema = (field: string) =>
  Type.Optional(
    Type.String({
      minLength: 1,
      maxLength: 256,
      description: `Rows whose ${field} contains this, ignoring case.`,
    }),
  );
