import type { SwaggerOptions } from '@fastify/swagger';

// The document is generated from the schemas the routes already declare. No
// schema is restated here, and a wrong document means a wrong route schema.
export const openapiOptions: SwaggerOptions = {
  // Without this the shared schema is named `def-0`. The document is correct
  // either way, and unreadable without it.
  refResolver: {
    buildLocalReference: (schema, _baseUri, _fragment, index) =>
      (schema.$id as string | undefined) ?? `def-${index}`,
  },
  openapi: {
    info: {
      title: 'Hotel API',
      description: 'Sessions, hotels and the rooms beneath them.',
      version: '1.0.0',
    },
    // Named here so each group carries a blurb. A route's own `tags` entry that
    // matches none of these still documents, in a group with no description.
    tags: [
      { name: 'Health', description: 'Liveness and readiness, outside the version prefix.' },
      { name: 'Auth', description: 'Sessions. Register and login are the only anonymous routes.' },
      { name: 'Hotels', description: 'One tree, addressed by `me` or by uuid.' },
      { name: 'Rooms', description: 'Mounted beneath a hotel, and authorized by that path.' },
      { name: 'Users', description: 'Every account, which only the operator may list.' },
    ],
  },
};
