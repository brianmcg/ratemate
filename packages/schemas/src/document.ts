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
