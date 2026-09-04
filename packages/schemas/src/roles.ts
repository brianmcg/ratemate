import { Type } from 'typebox';

// The two values apps/api's users.ts CHECK constraint permits. A closed set of
// strings uses Type.Enum, not a union of Type.Literal: an unknown role reports
// one failure rather than one per branch.
export const ROLES = ['admin', 'user'] as const;

export type Role = (typeof ROLES)[number];

export const roleSchema = Type.Enum(ROLES);
