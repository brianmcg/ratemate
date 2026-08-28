/**
 XO's config, in its own file rather than a `xo` key in package.json. Both are
 supported; this matches how every other tool here is configured (.prettierrc,
 .nvmrc, drizzle.config.json) and leaves room to `import` a shareable config,
 which the package.json form cannot do -- it only holds serializable values.

 Kept as .js, not .ts: tsconfig.json sets rootDir to ./src with no `include`,
 so a root-level .ts file would be pulled into the program and fail typecheck
 with TS6059. A .js file is ignored while allowJs stays off.

 @type {import('xo').FlatXoConfig}
 */
const xoConfig = [
  {
    settings: {
      // Pins @api/* to import-x/order's *internal* group, which sorts after
      // relative imports -- write './thing.js' first, then '@api/...'.
      //
      // Without this the group depends on whether the TypeScript path alias
      // resolved. The CLI resolves it and calls it internal; an editor that
      // does not sees a bare specifier, calls it external, and demands the
      // opposite order. That mismatch had `yarn lint` passing on a file the
      // editor flagged. The regex decides it without relying on resolution.
      'import-x/internal-regex': '^@api/',
    },
    rules: {
      // XO 4 keeps the stylistic rules under @stylistic/*, not
      // @typescript-eslint/*. These match .prettierrc, so the formatter and the
      // linter cannot disagree about the same file.
      '@stylistic/quotes': ['error', 'single'],
      '@stylistic/indent': ['error', 2],
      '@stylistic/object-curly-spacing': ['error', 'always'],
      '@stylistic/object-curly-newline': 'off',
      '@stylistic/arrow-parens': ['error', 'always'],
      // Node's `process` is a global here; requiring the explicit import buys
      // nothing in an app that is never bundled for a browser.
      'n/prefer-global/process': 'off',
    },
  },
];

export default xoConfig;
