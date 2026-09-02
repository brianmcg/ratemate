import type { ReactNode } from 'react';
import { Navigate } from 'react-router';
import { useAuth, type Role } from '@/lib/auth-context';

function dashboardPathForRole(role: Role): string {
  return role === 'admin' ? '/admin' : '/dashboard';
}

type RequireRoleProps = {
  role: Role;
  children: ReactNode;
};

// Is this session allowed on this route? Only ever mounted inside RequireAuth,
// which already guarantees `authenticated` before this renders.
function RequireRole({ role, children }: RequireRoleProps) {
  const auth = useAuth();

  if (auth.status !== 'authenticated') return null;
  if (auth.session.role !== role) {
    return <Navigate to={dashboardPathForRole(auth.session.role)} replace />;
  }

  return children;
}

export default RequireRole;
export { dashboardPathForRole };
