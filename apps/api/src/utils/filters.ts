// LIKE reads `%` and `_` as wildcards, so a caller typing one would match rows
// it does not name — a filter of `%` would match everything. Backslash is
// Postgres' default escape, and it MUST be escaped first or it would escape
// the escapes added after it.
export const containsPattern = (value: string): string =>
  `%${value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`;
