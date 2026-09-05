import type { SwaggerOptions } from '@fastify/swagger';
import { CSRF_HEADER_NAME } from 'schemas';
import { env } from '@api/utils/index.js';

// The document is generated from the schemas the routes already declare. No
// schema is restated here, and a wrong document means a wrong route schema.
export const openapiOptions: SwaggerOptions = {
  // Without this the shared schema is named `def-0`. The document is correct
  // either way, and unreadable without it.
  refResolver: {
    buildLocalReference: (schema, _baseUri, _fragment, index) =>
      (schema.$id as string | undefined) ?? `def-${index}`,
  },
  // Fastify records a collection mounted at `/` under `prefix + '/'`. It serves
  // both spellings, and the document names the one every other path uses.
  transform: ({ schema, url }) => ({
    schema,
    url: url.length > 1 && url.endsWith('/') ? url.slice(0, -1) : url,
  }),
  openapi: {
    // 3.1, not the generator's 3.0 default: a nullable field renders as
    // `type: 'null'` inside an `anyOf`, which 3.0 has no spelling for and its
    // schema refuses. Under 3.0 a generated client types a session's
    // `hotelId` as a string and loses the null that means it owns none.
    openapi: '3.1.0',
    info: {
      title: 'Hotel API',
      description:
        'Sessions and hotels. `/v1/hotels` and `/v1/users` answer JSON:API documents; `/v1/auth/*`' +
        ' and `/health` do not, and answer the shapes described here. Every failure answers a JSON:API' +
        ' errors document. The API serves and accepts `application/json`, not the JSON:API media type' +
        ' `application/vnd.api+json` that the specification requires. That is a settled deviation, not' +
        ' pending work: negotiating a media type buys nothing while every consumer is built from this' +
        " repo's shared schemas. Recorded, with the condition that would reopen it, in spec 0020.",
      version: '1.0.0',
    },
    // The base URL a client generated from this document will call.
    servers: [{ url: env.API_PUBLIC_URL }],
    components: {
      securitySchemes: {
        // Neither is readable by script, and neither can be set cross-site
        // without a preflight the allowlist refuses.
        sessionCookie: { type: 'apiKey', in: 'cookie', name: 'sid' },
        csrfToken: { type: 'apiKey', in: 'header', name: CSRF_HEADER_NAME },
      },
    },
    // The default every route inherits. A route that needs less says so with
    // `anonymous`, and a mutating one with `sessionAndCsrf`.
    security: [{ sessionCookie: [] }],
    // Named here so each group carries a blurb. A route's own `tags` entry that
    // matches none of these still documents, in a group with no description.
    tags: [
      { name: 'Health', description: 'Liveness and readiness, outside the version prefix.' },
      { name: 'Auth', description: 'Sessions. Register and login are the only anonymous routes.' },
      { name: 'Hotels', description: 'One tree, addressed by `me` or by uuid.' },
      { name: 'Users', description: 'Every account, managed only by the operator.' },
    ],
  },
};

// Readonly, as `schema.security` declares it: one instance is shared by every
// route that names it.
type SecurityRequirements = ReadonlyArray<Record<string, readonly string[]>>;

// The two health probes, register and login. There is no session to protect yet.
export const anonymous: SecurityRequirements = [];

// A mutating route reads the token the session carries.
export const sessionAndCsrf: SecurityRequirements = [{ sessionCookie: [], csrfToken: [] }];
