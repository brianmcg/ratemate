/**
 Stays .js. The TS6059 reason no longer applies -- tsconfig.json dropped rootDir
 when the tests moved out of src -- but nothing has been verified about loading
 this as TypeScript, so do not convert it on the strength of that alone.

 @type {import('xo').FlatXoConfig}
 */
const xoConfig = [
  {
    settings: {
      // Pins @api/* and @tests/* to the internal group, which sorts after relative
      // imports.
      // Without this the group depends on whether the alias resolved, and an
      // editor that cannot resolve it demands the opposite order.
      'import-x/internal-regex': '^@(api|tests)/',
    },
    rules: {
      // XO 4 keeps these under @stylistic/*. They MUST match .prettierrc.
      '@stylistic/quotes': ['error', 'single'],
      '@stylistic/indent': ['error', 2],
      '@stylistic/object-curly-spacing': ['error', 'always'],
      '@stylistic/object-curly-newline': 'off',
      '@stylistic/arrow-parens': ['error', 'always'],
      // `process` is a global; this app is never bundled for a browser.
      'n/prefer-global/process': 'off',
      // TypeBox builds schemas with `Type.Object()` and validates with
      // `Value.Assert()`. They are factories and functions, not constructors,
      // and PascalCase is the library's own API. Without this every schema line
      // is an error.
      'new-cap': ['error', { capIsNewExceptionPattern: String.raw`^(Type|Value)\.` }],
    },
  },
  {
    // The error registry holds constructors, invoked with `new`, so PascalCase
    // is correct for them. They are values rather than class declarations, so
    // the rule cannot tell on its own.
    files: ['src/utils/errors.ts'],
    rules: {
      '@typescript-eslint/naming-convention': [
        'error',
        { selector: 'variable', format: ['strictCamelCase', 'UPPER_CASE', 'PascalCase'] },
      ],
    },
  },
];

export default xoConfig;
