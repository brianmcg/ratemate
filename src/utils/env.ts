/* eslint-disable @typescript-eslint/naming-convention -- env var keys are uppercase by convention */
import { z } from 'zod';
// eslint-disable-next-line import-x/no-unassigned-import -- loads dotenv's side effect of populating process.env
import 'dotenv/config';

const parseOriginList = (value: string) =>
  value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

const envSchema = z.object({
  DATABASE_URL: z.string().default('postgres://user:password@127.0.0.1:5432/postgres'),
  REDIS_URL: z.string().default('redis://127.0.0.1:6379/'),
  PORT: z.coerce.number().default(8080),
  HOST: z.string().default('127.0.0.1'),
  // Comma-separated allowlist of origins permitted to send credentialed
  // cross-origin requests. Set this per environment; the default covers a
  // frontend running locally in development.
  CORS_ORIGINS: z.string().default('http://localhost:3000').transform(parseOriginList),
});

export const env = envSchema.parse(process.env);
