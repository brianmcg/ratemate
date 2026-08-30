/* eslint-disable @typescript-eslint/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import fastify from 'fastify';
import { docsPlugin } from '@api/routes/index.js';
import { env } from '@api/utils/index.js';

// Needs no database or redis: the plugin registers the generator and the UI,
// and nothing beneath them reads a request.
const buildWith = async (isEnabled: boolean) => {
  const app = fastify();

  await app.register(docsPlugin, { enabled: isEnabled });
  await app.ready();

  return app;
};

const statusesFor = async (isEnabled: boolean) => {
  const app = await buildWith(isEnabled);
  const paths = ['/docs', '/docs/json', '/docs/static/swagger-ui.css'];
  const responses = await Promise.all(paths.map(async (url) => app.inject({ url })));

  await app.close();

  return responses.map(({ statusCode }) => statusCode);
};

describe('documentation exposure', () => {
  test('serves the document and its UI when enabled', async () => {
    assert.deepEqual(await statusesFor(true), [200, 200, 200]);
  });

  // Unregistered, not forbidden: a 403 would report that a document exists.
  test('registers nothing when disabled', async () => {
    assert.deepEqual(await statusesFor(false), [404, 404, 404]);
  });

  test('advertises the base URL a generated client will call', async () => {
    const app = await buildWith(true);
    const response = await app.inject({ url: '/docs/json' });
    const document = response.json<{ servers: Array<{ url: string }> }>();

    await app.close();

    assert.equal(document.servers.length, 1);
    assert.equal(document.servers[0]?.url, env.API_PUBLIC_URL);
  });
});
