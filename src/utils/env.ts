/* eslint-disable @typescript-eslint/naming-convention -- env var keys are uppercase by convention */
import { Type } from 'typebox';
import { Value } from 'typebox/value';
// eslint-disable-next-line import-x/no-unassigned-import -- loads dotenv's side effect of populating process.env
import 'dotenv/config';

const parseList = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

// Production MUST have no default, so a missing variable fails at boot rather
// than connecting to localhost and looking healthy.
const connectionString = (isProduction: boolean, developmentDefault: string) =>
  isProduction
    ? Type.String({ format: 'uri' })
    : Type.String({ format: 'uri', default: developmentDefault });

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

// Built per call, not once at import. Production drops the development
// defaults, so the two shapes are different schemas. A module-level flag read
// from the live process.env would make that branch unreachable from a test,
// and it is the branch whose failure is a production boot against localhost.
const buildEnvSchema = (isProduction: boolean) =>
  Type.Object({
    NODE_ENV: Type.Enum(['development', 'test', 'production'], { default: 'development' }),
    DATABASE_URL: connectionString(
      isProduction,
      'postgres://user:password@127.0.0.1:5432/postgres',
    ),
    REDIS_URL: connectionString(isProduction, 'redis://127.0.0.1:6379/'),
    PORT: Type.Integer({ default: 8080 }),
    HOST: Type.String({ default: '127.0.0.1' }),
    // Origins allowed to send credentialed cross-origin requests. Validated as
    // the string it arrives as; parseEnv splits it below.
    CORS_ORIGINS: Type.String({ default: 'http://localhost:3000' }),
    TRUST_PROXY: Type.String({ default: 'false' }),
    // Counted in Redis, so replicas share one allowance.
    RATE_LIMIT_MAX: Type.Integer({ exclusiveMinimum: 0, default: 100 }),
    RATE_LIMIT_WINDOW: Type.String({ default: '1 minute' }),
    // Applied to register and login alike, far stricter than the global one and
    // over a long window: credential stuffing and address enumeration are slow
    // and patient rather than bursty. The limiter keys by method and url, so the
    // two routes still get independent counters from this one policy.
    AUTH_RATE_LIMIT_MAX: Type.Integer({ exclusiveMinimum: 0, default: 10 }),
    AUTH_RATE_LIMIT_WINDOW: Type.String({ default: '15 minutes' }),
    // Pino's levels. 'info' carries the per-request lines.
    LOG_LEVEL: Type.Enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'], {
      default: 'info',
    }),
    // Signs the session cookie. Production MUST set its own; the development
    // default is public and signs nothing worth forging.
    COOKIE_SECRET: isProduction
      ? Type.String({ minLength: 32 })
      : Type.String({ minLength: 32, default: 'development-cookie-secret-not-for-production' }),
    // Read only by `yarn db:seed`. Optional, so the app boots without them.
    ADMIN_EMAIL: Type.Optional(Type.String()),
    ADMIN_PASSWORD: Type.Optional(Type.String()),
    // Refreshed on every read, so this bounds idle time, not total session age.
    SESSION_TTL_S: Type.Integer({ exclusiveMinimum: 0, default: 604_800 }),
    // SHOULD stay below the orchestrator's grace period (Kubernetes: 30s).
    SHUTDOWN_TIMEOUT_MS: Type.Integer({ exclusiveMinimum: 0, default: 10_000 }),
  });

// Composed explicitly, and in this order. Clean drops the rest of process.env,
// Default fills what was not set, Convert turns the strings an environment
// always carries into numbers, and Check is what rejects a bad value.
// Value.Parse's pipeline argument does not apply defaults the way these do.
//
// Exported so a test can drive it with a source other than process.env; the
// module reads process.env exactly once, below.
//
// The source is copied first. Clean, Default and Convert each work in place on
// the object they are handed, so passing process.env straight through would
// strip every variable this schema does not declare from the live environment.
export const parseEnv = (source: Record<string, string | undefined>) => {
  // NODE_ENV shapes the schema and is itself one of the variables it declares.
  // Taken from the source, so parsing depends on nothing but its argument.
  const envSchema = buildEnvSchema(source.NODE_ENV === 'production');

  const parsed = Value.Convert(
    envSchema,
    Value.Default(envSchema, Value.Clean(envSchema, { ...source })),
  );

  // Check and Errors, never Assert. Assert throws an AssertError carrying the
  // whole parsed object as `cause.value`, and this runs at import: it escapes
  // uncaught, and Node prints a cause in full. One typo would put
  // COOKIE_SECRET, ADMIN_PASSWORD and the database password in DATABASE_URL
  // into the crash log, where the log pipeline collects them. A path and a rule
  // name the mistake; the value is no part of the diagnosis.
  if (!Value.Check(envSchema, parsed)) {
    const errors = Value.Errors(envSchema, parsed);
    const failures = errors.map((error) => `${error.instancePath} ${error.message}`);

    // Deduplicated, so one mistake reports one line. A keyword that reports
    // per branch -- a union -- would otherwise repeat the same path.
    throw new Error(`invalid configuration: ${[...new Set(failures)].join('; ')}`);
  }

  // JSON Schema validates but does not transform, so these two are parsed here
  // rather than in the schema.
  return {
    ...parsed,
    CORS_ORIGINS: parseList(parsed.CORS_ORIGINS),
    TRUST_PROXY: parseTrustProxy(parsed.TRUST_PROXY),
  };
};

export const env = parseEnv(process.env);
