/* eslint-disable @typescript-eslint/naming-convention -- env var keys are uppercase by convention */
import { z } from 'zod';
// eslint-disable-next-line import-x/no-unassigned-import -- loads dotenv's side effect of populating process.env
import 'dotenv/config';

// Read straight from process.env rather than through `env`: it decides how the
// schema below is built, so it has to be known before that schema is parsed.
const isProduction = process.env.NODE_ENV === 'production';

const parseList = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

// Connection strings fall back to the local docker-compose services in
// development, so the repo runs with no .env at all. In production there is no
// default: a missing or misspelled variable has to fail at boot rather than
// quietly connecting to localhost and looking healthy.
const connectionString = (developmentDefault: string) =>
  isProduction ? z.url() : z.url().default(developmentDefault);

// Which proxies, if any, may set X-Forwarded-For. Defaults to trusting none:
// with a blanket `true` any client can spoof its own address, which matters as
// soon as anything logs or rate-limits by IP. Accepts 'true', 'false', or a
// comma-separated list of trusted addresses/subnets.
const parseTrustProxy = (value: string): boolean | string[] => {
  if (value === 'true') {
    return true;
  }

  if (value === 'false') {
    return false;
  }

  return parseList(value);
};

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: connectionString('postgres://user:password@127.0.0.1:5432/postgres'),
  REDIS_URL: connectionString('redis://127.0.0.1:6379/'),
  PORT: z.coerce.number().default(8080),
  HOST: z.string().default('127.0.0.1'),
  // Comma-separated allowlist of origins permitted to send credentialed
  // cross-origin requests. Set this per environment; the default covers a
  // frontend running locally in development.
  CORS_ORIGINS: z.string().default('http://localhost:3000').transform(parseList),
  TRUST_PROXY: z.string().default('false').transform(parseTrustProxy),
  // Requests allowed per client per window. Counted in Redis, so the allowance
  // is shared across replicas rather than granted once per process.
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  RATE_LIMIT_WINDOW: z.string().default('1 minute'),
  // Pino's levels. 'info' carries request/response lines; drop to 'warn' to
  // quieten a test run, raise to 'debug' when diagnosing one.
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // How long a graceful shutdown may take before the process exits anyway.
  // Keep it below the orchestrator's own grace period (Kubernetes defaults to
  // 30s), so the app gives up first and exits on its own terms.
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
});

export const env = envSchema.parse(process.env);
