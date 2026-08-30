import type { SwaggerOptions } from '@fastify/swagger';

// The document is generated from the schemas the routes already declare. No
// schema is restated here, and a wrong document means a wrong route schema.
export const openapiOptions: SwaggerOptions = {
  openapi: {
    info: {
      title: 'Hotel API',
      description: 'Sessions, hotels and the rooms beneath them.',
      version: '1.0.0',
    },
  },
};
