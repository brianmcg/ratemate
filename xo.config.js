/**
 This file MUST stay .js: tsconfig.json sets rootDir to ./src, so a root-level
 .ts file joins the program and fails typecheck with TS6059.

 @type {import('xo').FlatXoConfig}
 */
const xoConfig = [
  {
    settings: {
      // Pins @api/* to the internal group, which sorts after relative imports.
      // Without this the group depends on whether the alias resolved, and an
      // editor that cannot resolve it demands the opposite order.
      'import-x/internal-regex': '^@api/',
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
    },
  },
];

export default xoConfig;
