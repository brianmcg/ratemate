/* oxlint-disable typescript/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { inspect } from 'node:util';
import { parseEnv } from '@api/utils/index.js';

// Driven with an explicit source, whose NODE_ENV builds the schema, so the
// production shape is reachable without a real production boot.
describe('env parsing', () => {
  const secret = 'a-cookie-secret-of-at-least-32-chars';

  // Each test asserts which variable failed and why: a bare throws() also passes
  // when parsing fails for an unrelated reason.
  const refusedFor = (source: Record<string, string>, reason: RegExp): string[] => {
    try {
      parseEnv(source);
    } catch (error) {
      const paths = (error as Error).message
        .replace('invalid configuration: ', '')
        .split('; ')
        .filter((failure) => reason.test(failure))
        .map((failure) => failure.slice(0, failure.indexOf(' ')));

      // Deduplicated, so a keyword reporting per branch cannot inflate this count.
      return [...new Set(paths)];
    }

    return [];
  };

  test('fills every default from an empty environment', () => {
    const env = parseEnv({});

    assert.equal(env.NODE_ENV, 'development');
    assert.equal(env.PORT, 8080);
    assert.equal(env.HOST, '127.0.0.1');
    assert.equal(env.LOG_LEVEL, 'info');
    assert.equal(env.SESSION_TTL_S, 604_800);
    assert.equal(env.SHUTDOWN_TIMEOUT_MS, 10_000);
    assert.equal(env.DATABASE_URL, 'postgres://user:password@127.0.0.1:5432/postgres');
  });

  // Every value arrives as a string. Without coercion PORT would be '3000' and
  // listen() would be handed a string.
  test('coerces the numbers an environment can only carry as strings', () => {
    const env = parseEnv({ PORT: '3000', SESSION_TTL_S: '60', RATE_LIMIT_MAX: '7' });

    assert.equal(env.PORT, 3000);
    assert.equal(env.SESSION_TTL_S, 60);
    assert.equal(env.RATE_LIMIT_MAX, 7);
  });

  test('refuses a number that is not one', () => {
    assert.deepEqual(refusedFor({ PORT: 'eighty' }, /must be integer/v), ['/PORT']);
  });

  test('refuses a non-positive window or ttl', () => {
    assert.deepEqual(refusedFor({ RATE_LIMIT_MAX: '0' }, /must be > 0/v), ['/RATE_LIMIT_MAX']);
    assert.deepEqual(refusedFor({ SESSION_TTL_S: '-1' }, /must be > 0/v), ['/SESSION_TTL_S']);
  });

  // The transform JSON Schema cannot do: both are validated as strings first.
  test('splits CORS_ORIGINS into a list, trimming and dropping blanks', () => {
    const env = parseEnv({ CORS_ORIGINS: 'https://a.example.com, https://b.example.com,, ' });

    assert.deepEqual(env.CORS_ORIGINS, ['https://a.example.com', 'https://b.example.com']);
  });

  test('CORS_ORIGINS defaults to a single-item list, not a string', () => {
    assert.deepEqual(parseEnv({}).CORS_ORIGINS, ['http://localhost:3000']);
  });

  // A blanket `true` lets any client choose the IP the limiter keys on, so the
  // three cases MUST stay distinguishable.
  test('TRUST_PROXY reads as a boolean or a list, never a bare string', () => {
    assert.equal(parseEnv({}).TRUST_PROXY, false);
    assert.equal(parseEnv({ TRUST_PROXY: 'false' }).TRUST_PROXY, false);
    assert.equal(parseEnv({ TRUST_PROXY: 'true' }).TRUST_PROXY, true);
    assert.deepEqual(parseEnv({ TRUST_PROXY: '10.0.0.1, 10.0.0.2' }).TRUST_PROXY, [
      '10.0.0.1',
      '10.0.0.2',
    ]);
  });

  test('refuses a connection string that is not a url', () => {
    const uri = /format "uri"/v;

    assert.deepEqual(refusedFor({ DATABASE_URL: 'not a url' }, uri), ['/DATABASE_URL']);
    assert.deepEqual(refusedFor({ REDIS_URL: 'not a url' }, uri), ['/REDIS_URL']);
  });

  // Production has no default for this one, so a short value is the only way to
  // fail it outside production.
  test('refuses a cookie secret shorter than 32 characters', () => {
    const short = refusedFor({ COOKIE_SECRET: 'too-short' }, /fewer than 32 characters/v);

    assert.deepEqual(short, ['/COOKIE_SECRET']);
    assert.equal(parseEnv({ COOKIE_SECRET: secret }).COOKIE_SECRET, secret);
  });

  test('refuses an unknown NODE_ENV or LOG_LEVEL', () => {
    const notAllowed = /must be equal to one of the allowed values/v;

    assert.deepEqual(refusedFor({ NODE_ENV: 'staging' }, notAllowed), ['/NODE_ENV']);
    assert.deepEqual(refusedFor({ LOG_LEVEL: 'chatty' }, notAllowed), ['/LOG_LEVEL']);
  });

  // Clean, Default and Convert each work in place, so parseEnv copies first.
  // Without the copy, reading config strips undeclared variables from process.env.
  test('leaves its source untouched', () => {
    const source = { NODE_ENV: 'test', PORT: '42', SECRET: 'shh' };
    const before = structuredClone(source);

    parseEnv(source);

    assert.deepEqual(source, before, 'parseEnv MUST NOT strip or rewrite what it is given');
  });

  // Value.Assert throws carrying the entire parsed configuration, and parseEnv runs
  // at import, so one bad variable would put every secret in the crash log.
  test('names the variable that failed without printing any value', () => {
    const password = 'a-password-that-must-never-be-logged';
    let thrown: unknown;

    try {
      parseEnv({ DATABASE_URL: 'nope', COOKIE_SECRET: secret, USER_PASSWORD: password });
    } catch (error) {
      thrown = error;
    }

    // Node prints an uncaught exception through inspect(), so this covers the
    // message, the cause and anything else hung off the error.
    const printed = inspect(thrown, { depth: null });

    assert.match(printed, /\/DATABASE_URL must match format "uri"/v);
    assert.ok(!printed.includes(password), 'USER_PASSWORD MUST NOT reach the crash log');
    assert.ok(!printed.includes(secret), 'COOKIE_SECRET MUST NOT reach the crash log');
  });

  // The whole shell arrives in process.env. None of it MUST reach the config.
  test('drops variables the schema does not declare', () => {
    const env = parseEnv({ PATH: '/usr/bin', SHELL: '/bin/bash', AWS_SECRET_ACCESS_KEY: 'shh' });

    assert.deepEqual(
      Object.keys(env).filter((key) => ['PATH', 'SHELL', 'AWS_SECRET_ACCESS_KEY'].includes(key)),
      [],
    );
  });

  // Only `pnpm run db:seed` reads these; defaulted, so the script runs with no
  // configuration at all against a fresh clone.
  test('the seed account defaults to a dev admin', () => {
    const env = parseEnv({});

    assert.equal(env.USER_EMAIL, 'admin@dev.com');
    assert.equal(env.USER_PASSWORD, 'Password1@');
    assert.equal(env.USER_ROLE, 'admin');
  });

  test('refuses a USER_ROLE that is not a real role', () => {
    assert.deepEqual(refusedFor({ USER_ROLE: 'owner' }, /allowed values/v), ['/USER_ROLE']);
  });

  // The document publishes every path and parameter, so the default has to
  // differ by environment rather than being one value everywhere.
  test('DOCS_ENABLED reads as a boolean, and defaults on outside production', () => {
    assert.equal(parseEnv({}).DOCS_ENABLED, true);
    assert.equal(parseEnv({ DOCS_ENABLED: 'false' }).DOCS_ENABLED, false);
  });

  test('refuses a DOCS_ENABLED that is neither true nor false', () => {
    assert.deepEqual(refusedFor({ DOCS_ENABLED: 'yes' }, /allowed values/v), ['/DOCS_ENABLED']);
  });

  // A host and port with no scheme reads as a relative path to a generated
  // client, which then calls the machine it was generated on.
  test('refuses a base URL that is not one', () => {
    assert.equal(parseEnv({}).API_PUBLIC_URL, 'http://127.0.0.1:8080');
    assert.deepEqual(refusedFor({ API_PUBLIC_URL: 'not a url' }, /format "uri"/v), [
      '/API_PUBLIC_URL',
    ]);
  });

  // Production drops every development default: a missing variable MUST fail the
  // boot rather than connect to localhost and look healthy.
  describe('under NODE_ENV=production', () => {
    const complete = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://user:password@db:5432/app',
      REDIS_URL: 'redis://cache:6379/',
      COOKIE_SECRET: secret,
    };

    test('refuses a missing connection string or cookie secret', () => {
      const password = 'a-password-that-must-never-be-logged';
      let thrown: unknown;

      try {
        parseEnv({ NODE_ENV: 'production', USER_PASSWORD: password });
      } catch (error) {
        thrown = error;
      }

      const printed = inspect(thrown, { depth: null });

      assert.match(
        printed,
        /must have required properties DATABASE_URL, REDIS_URL, COOKIE_SECRET/v,
        'all three MUST lose their development default',
      );
      assert.ok(!printed.includes(password), 'USER_PASSWORD MUST NOT reach the crash log');
    });

    // The server reads none of the three, so requiring them here would fail a
    // boot over configuration only `pnpm run db:seed` ever looks at.
    test('boots with no seed account configured at all', () => {
      const env = parseEnv(complete);

      assert.equal(env.USER_EMAIL, undefined, 'the public development default MUST NOT apply here');
      assert.equal(env.USER_PASSWORD, undefined);
      assert.equal(env.USER_ROLE, undefined);
    });

    test('takes a seed account when one is given', () => {
      const env = parseEnv({ ...complete, USER_EMAIL: 'real@corp.com', USER_ROLE: 'user' });

      assert.equal(env.USER_EMAIL, 'real@corp.com');
      assert.equal(env.USER_ROLE, 'user');
    });

    // Losing the default MUST NOT lose the validation with it.
    test('still refuses a USER_ROLE that is not a real role', () => {
      const refused = refusedFor({ ...complete, USER_ROLE: 'owner' }, /allowed values/v);

      assert.deepEqual(refused, ['/USER_ROLE']);
    });

    test('leaves the document unserved unless asked for', () => {
      assert.equal(parseEnv(complete).DOCS_ENABLED, false);
      assert.equal(parseEnv({ ...complete, DOCS_ENABLED: 'true' }).DOCS_ENABLED, true);
    });

    test('takes the configuration it is given, with no localhost fallback', () => {
      const env = parseEnv(complete);

      assert.equal(env.DATABASE_URL, complete.DATABASE_URL);
      assert.equal(env.REDIS_URL, complete.REDIS_URL);
      assert.equal(env.COOKIE_SECRET, secret);
    });
  });
});
