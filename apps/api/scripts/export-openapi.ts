import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildApp } from '@api/app.js';
import { logger } from '@api/utils/index.js';

// Resolved from this file, not the cwd, so it always lands at apps/api/openapi.json.
const outPath = path.join(import.meta.dirname, '..', 'openapi.json');

const run = async () => {
  const app = await buildApp();

  try {
    await app.ready();

    if (typeof app.swagger !== 'function') {
      throw new Error('OpenAPI generator is not registered — set DOCS_ENABLED=true and retry.');
    }

    await writeFile(outPath, `${JSON.stringify(app.swagger(), null, 2)}\n`);
    logger.info({ outPath }, 'wrote openapi document');
  } finally {
    await app.close();
  }
};

try {
  await run();
} catch (error: unknown) {
  logger.fatal({ err: error }, 'failed to export openapi document');
  process.exitCode = 1;
}
