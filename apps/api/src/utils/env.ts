import { Type } from 'typebox';
import { Value } from 'typebox/value';
// oxlint-disable-next-line import/no-unassigned-import -- loads dotenv's side effect of populating process.env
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

// A blanket `true` lets any client spoof the IP the limiter and the logs key on.
const parseTrustProxy = (value: string): boolean | string[] => {
  if (value === 'true') {
    return true;
  }

  if (value === 'false') {
    return false;
  }

  return parseList(value);
};

// Built per call, not once at import: production drops the development defaults,
// and a module-level flag would put that branch beyond any test.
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
    // Validated as the string it arrives as; parseEnv splits it below.
    CORS_ORIGINS: Type.String({ default: 'http://localhost:3000' }),
    TRUST_PROXY: Type.String({ default: 'false' }),
    // Counted in Redis, so replicas share one allowance.
    RATE_LIMIT_MAX: Type.Integer({ exclusiveMinimum: 0, default: 100 }),
    RATE_LIMIT_WINDOW: Type.String({ default: '1 minute' }),
    // Stricter and over a long window: credential stuffing is patient, not bursty.
    // The limiter keys by method and url, so register and login count separately.
    AUTH_RATE_LIMIT_MAX: Type.Integer({ exclusiveMinimum: 0, default: 10 }),
    AUTH_RATE_LIMIT_WINDOW: Type.String({ default: '15 minutes' }),
    LOG_LEVEL: Type.Enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'], {
      default: 'info',
    }),
    // Signs the session cookie. Production MUST set its own; the default is public.
    COOKIE_SECRET: isProduction
      ? Type.String({ minLength: 32 })
      : Type.String({ minLength: 32, default: 'development-cookie-secret-not-for-production' }),
    // Read only by `pnpm run db:seed`; nothing in the running server reads them.
    // Optional, so a boot cannot fail over a variable the server never reads, and
    // undefaulted under production, so seeding there MUST be given real values
    // rather than quietly creating the public development account. seed.ts is
    // what refuses to run without them.
    USER_EMAIL: Type.Optional(
      isProduction ? Type.String() : Type.String({ default: 'admin@dev.com' }),
    ),
    USER_PASSWORD: Type.Optional(
      isProduction ? Type.String() : Type.String({ default: 'Password1@' }),
    ),
    USER_ROLE: Type.Optional(
      isProduction
        ? Type.Enum(['admin', 'user'])
        : Type.Enum(['admin', 'user'], { default: 'admin' }),
    ),
    // Refreshed on every read, so this bounds idle time, not total session age.
    SESSION_TTL_S: Type.Integer({ exclusiveMinimum: 0, default: 604_800 }),
    // SHOULD stay below the orchestrator's grace period (Kubernetes: 30s).
    SHUTDOWN_TIMEOUT_MS: Type.Integer({ exclusiveMinimum: 0, default: 10_000 }),
    // Serving the document publishes every path, parameter and error code. Off
    // in production unless an operator asks for it. An enum, so a typo fails the
    // boot rather than reading as false.
    DOCS_ENABLED: Type.Enum(['true', 'false'], { default: isProduction ? 'false' : 'true' }),
    // Read only by the document, as the base URL a client should call. A wrong
    // value misleads a reader of the docs; it cannot affect what the API serves.
    API_PUBLIC_URL: Type.String({ format: 'uri', default: 'http://127.0.0.1:8080' }),
  });

export const parseEnv = (source: Record<string, string | undefined>) => {
  // NODE_ENV shapes the schema and is itself one of the variables it declares.
  // Taken from the source, so parsing depends on nothing but its argument.
  const envSchema = buildEnvSchema(source.NODE_ENV === 'production');

  // Copied first: Clean, Default and Convert each work in place, and would
  // otherwise strip every undeclared variable from process.env itself.
  const parsed = Value.Convert(
    envSchema,
    Value.Default(envSchema, Value.Clean(envSchema, { ...source })),
  );

  // Check and Errors, never Assert: Assert carries the whole parsed object as
  // `cause.value`, and this runs at import, so secrets would reach the crash log.
  if (!Value.Check(envSchema, parsed)) {
    const errors = Value.Errors(envSchema, parsed);
    const failures = errors.map((error) => `${error.instancePath} ${error.message}`);

    // Deduplicated, so a keyword that reports per branch does not repeat one path.
    throw new Error(`invalid configuration: ${[...new Set(failures)].join('; ')}`);
  }

  // JSON Schema validates but does not transform, so these three are parsed here.
  return {
    ...parsed,
    CORS_ORIGINS: parseList(parsed.CORS_ORIGINS),
    TRUST_PROXY: parseTrustProxy(parsed.TRUST_PROXY),
    DOCS_ENABLED: parsed.DOCS_ENABLED === 'true',
  };
};

export const env = parseEnv(process.env);
