import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/lib/auth-context';
import { Translate } from '@/i18n/Translate';
import { roleLabelKey } from '@/i18n/roles';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

type RoleLandingPageProps = {
  title: ReactNode;
};

// Shared body for the two placeholder role landing pages (DashboardPage, AdminPage) — each
// stays its own file/route so real, role-specific content can replace this independently.
function RoleLandingPage({ title }: RoleLandingPageProps) {
  const { t } = useTranslation();
  const auth = useAuth();
  const navigate = useNavigate();

  // Unreachable outside a render nested in ProtectedRoute, which already
  // guarantees this before mounting the page.
  if (auth.status !== 'authenticated') return null;

  const handleLogout = async () => {
    await auth.logout();
    void navigate('/login');
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>{title}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="text-sm">
            <Translate
              i18nKey="roleLanding.signedInAs"
              values={{
                email: auth.session.email,
                role: t(roleLabelKey[auth.session.role]),
              }}
            />
          </p>
          <Button variant="outline" onClick={() => void handleLogout()}>
            <Translate i18nKey="common.logOut" />
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

export { RoleLandingPage };
