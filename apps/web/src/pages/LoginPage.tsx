import { Navigate } from 'react-router';
import { useAuth } from '@/lib/auth-context';
import { dashboardPathForRole } from '@/components/ProtectedRoute';
import { LoadingScreen } from '@/components/LoadingScreen';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

// Static placeholder — the real form arrives in Task 4 of tasks/plan.md.
function LoginPage() {
  const auth = useAuth();

  if (auth.status === 'loading') return <LoadingScreen />;
  if (auth.status === 'authenticated') {
    return <Navigate to={dashboardPathForRole(auth.session.role)} replace />;
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Log in</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground text-sm">Login form goes here.</p>
        </CardContent>
      </Card>
    </div>
  );
}

export default LoginPage;
