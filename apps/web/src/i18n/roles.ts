import type { ParseKeys } from 'i18next';
import type { Role } from '@/lib/auth-context';

// A Record over Role, not a switch: TypeScript already rejects a missing key or an
// extra one, so ROLES gaining a third value is a compile error here with no separate
// exhaustiveness check needed.
const roleLabelKey: Record<Role, ParseKeys> = {
  admin: 'common.roles.admin',
  user: 'common.roles.user',
};

export { roleLabelKey };
