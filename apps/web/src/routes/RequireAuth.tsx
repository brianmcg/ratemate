import { Navigate, Outlet } from 'react-router';
import { useAuth } from '@/lib/auth-context';
import LoadingScreen from '@/components/common/LoadingScreen';

// Layout route: is anyone logged in? AppShell and RequireRole, nested beneath
// this in the route tree, both rely on that already being settled.
function RequireAuth() {
  const auth = useAuth();

  if (auth.status === 'loading') return <LoadingScreen />;
  if (auth.status === 'unauthenticated') return <Navigate to="/login" replace />;

  return <Outlet />;
}

export default RequireAuth;
