import { Type } from 'typebox';

// The two values apps/api's users.ts CHECK constraint permits. A closed set of
// strings uses Type.Enum, not a union of Type.Literal: an unknown role reports
// one failure rather than one per branch.
export const ROLES = ['admin', 'user'] as const;

export type Role = (typeof ROLES)[number];

export const roleSchema = Type.Enum(ROLES);

// A `filter[role]` is a comma-separated set of exact values, so the pattern is
// built from ROLES rather than spelled again: a role added there is accepted
// here at once, and one that is not a role is a 400 from the schema itself.
const ROLE_ALTERNATION = ROLES.join('|');

export const ROLE_SET_PATTERN = `^(${ROLE_ALTERNATION})(,(${ROLE_ALTERNATION}))*$`;
