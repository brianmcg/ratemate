import { useNavigate } from 'react-router';
import { useAuth } from '@/lib/auth-context';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

function DashboardPage() {
  const auth = useAuth();
  const navigate = useNavigate();

  // Unreachable outside a render nested in ProtectedRoute role="user", which
  // already guarantees this before mounting the page.
  if (auth.status !== 'authenticated') return null;

  const handleLogout = async () => {
    await auth.logout();
    void navigate('/login');
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Dashboard</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="text-sm">
            Signed in as {auth.session.email} ({auth.session.role})
          </p>
          <Button variant="outline" onClick={() => void handleLogout()}>
            Log out
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

export default DashboardPage;
