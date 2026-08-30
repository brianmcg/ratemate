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
  },
};
