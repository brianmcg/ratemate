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
