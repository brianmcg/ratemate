import type { ReactNode } from 'react';
import { Navigate } from 'react-router';
import { useAuth, type Role } from '@/lib/auth-context';
import { LoadingScreen } from '@/components/LoadingScreen';

function dashboardPathForRole(role: Role): string {
  return role === 'admin' ? '/admin' : '/dashboard';
}

type ProtectedRouteProps = {
  role: Role;
  children: ReactNode;
};

// The single place the redirect table from docs/specs/0006-login-screen.md is
// implemented, so a wrong-role or logged-out visit is refused the same way
// everywhere rather than repeated per page.
function ProtectedRoute({ role, children }: ProtectedRouteProps) {
  const auth = useAuth();

  if (auth.status === 'loading') return <LoadingScreen />;
  if (auth.status === 'unauthenticated') return <Navigate to="/login" replace />;
  if (auth.session.role !== role) {
    return <Navigate to={dashboardPathForRole(auth.session.role)} replace />;
  }

  return children;
}

export { ProtectedRoute, dashboardPathForRole };
