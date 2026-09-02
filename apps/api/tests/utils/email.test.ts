/* oxlint-disable typescript/no-floating-promises -- node:test owns the promises describe() and test() return */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Value } from 'typebox/value';
import { EMAIL_MAX_LENGTH, emailSchema } from 'schemas';
import { users } from '@api/db/schema/index.js';

// One rule, in `packages/schemas`, read as a schema by the routes' ajv and by
// `db:seed`, and as a pattern by apps/web's forms. A `format` would be a name
// each of those resolves for itself; a pattern is the rule.
describe('the stored email rule', () => {
  test('accepts an address', () => {
    assert.equal(Value.Check(emailSchema, 'real@corp.com'), true);
    assert.equal(Value.Check(emailSchema, 'admin@dev.com'), true);
    assert.equal(Value.Check(emailSchema, 'user.name+tag@corp.co.uk'), true);
  });

  test('refuses one that is not', () => {
    assert.equal(Value.Check(emailSchema, 'not-an-email'), false);
    assert.equal(Value.Check(emailSchema, 'two@@at.com'), false);
    assert.equal(Value.Check(emailSchema, ''), false);
  });

  // The case that started this: zod's own .email() accepted it where the routes
  // refused it, so the form let through what the API would answer 400 to.
  test('refuses a domain label ending in a hyphen', () => {
    assert.equal(Value.Check(emailSchema, 'a@b-.com'), false);
  });

  // Padding is refused rather than trimmed: every writer stores the address as
  // given, and login compares lower(email) without trimming either, so a padded
  // one would be stored unusable.
  test('refuses a padded address', () => {
    assert.equal(Value.Check(emailSchema, '  real@corp.com  '), false);
  });

  // The coupling the rule cannot state, asserted against the column itself
  // rather than a restated 256: a longer address would reach it and fail as a
  // driver error rather than a refusal.
  test('never admits more than the column stores', () => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- drizzle does not surface a varchar's length on its public type
    const column = users.email as unknown as { length: number };
    const domain = '@corp.com';
    const addressOfLength = (total: number) => `${'x'.repeat(total - domain.length)}${domain}`;

    assert.equal(EMAIL_MAX_LENGTH, column.length, 'the rule MUST be bounded by the column');
    assert.equal(
      Value.Check(emailSchema, addressOfLength(column.length)),
      true,
      'the longest it holds MUST fit',
    );
    assert.equal(
      Value.Check(emailSchema, addressOfLength(column.length + 1)),
      false,
      'one character more MUST be refused before it ever reaches the column',
    );
  });
});
