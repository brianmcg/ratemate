import type { ReactNode } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';

type RoleLandingPageProps = {
  title: ReactNode;
};

// Shared body for the two placeholder role landing pages (DashboardPage, AdminPage) — each
// stays its own file/route so real, role-specific content can replace this independently.
function RoleLandingPage({ title }: RoleLandingPageProps) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>{title}</CardTitle>
        </CardHeader>
      </Card>
    </div>
  );
}

export { RoleLandingPage };
