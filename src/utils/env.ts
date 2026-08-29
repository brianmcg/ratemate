/* eslint-disable @typescript-eslint/naming-convention -- env var keys are uppercase by convention */
import { z } from 'zod';
// eslint-disable-next-line import-x/no-unassigned-import -- loads dotenv's side effect of populating process.env
import 'dotenv/config';

// Read from process.env, not `env`: it shapes the schema below.
const isProduction = process.env.NODE_ENV === 'production';

const parseList = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

// Production MUST have no default, so a missing variable fails at boot rather
// than connecting to localhost and looking healthy.
const connectionString = (developmentDefault: string) =>
  isProduction ? z.url() : z.url().default(developmentDefault);

// Which proxies may set X-Forwarded-For: 'true', 'false', or a list of
// addresses. A blanket `true` lets any client spoof the IP the limiter keys on.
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
  // Origins allowed to send credentialed cross-origin requests.
  CORS_ORIGINS: z.string().default('http://localhost:3000').transform(parseList),
  TRUST_PROXY: z.string().default('false').transform(parseTrustProxy),
  // Counted in Redis, so replicas share one allowance.
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  RATE_LIMIT_WINDOW: z.string().default('1 minute'),
  // Applied to register and login alike, far stricter than the global one and
  // over a long window: credential stuffing and address enumeration are slow
  // and patient rather than bursty. The limiter keys by method and url, so the
  // two routes still get independent counters from this one policy.
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  AUTH_RATE_LIMIT_WINDOW: z.string().default('15 minutes'),
  // Pino's levels. 'info' carries the per-request lines.
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // Signs the session cookie. Production MUST set its own; the development
  // default is public and signs nothing worth forging.
  COOKIE_SECRET: isProduction
    ? z.string().min(32)
    : z.string().min(32).default('development-cookie-secret-not-for-production'),
  // Read only by `yarn db:seed`. Optional, so the app boots without them.
  ADMIN_EMAIL: z.string().optional(),
  ADMIN_PASSWORD: z.string().optional(),
  // Refreshed on every read, so this bounds idle time, not total session age.
  SESSION_TTL_S: z.coerce.number().int().positive().default(604_800),
  // SHOULD stay below the orchestrator's grace period (Kubernetes: 30s).
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
});

export const env = envSchema.parse(process.env);
