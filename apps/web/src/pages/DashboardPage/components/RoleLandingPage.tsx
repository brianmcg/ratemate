import type { ReactNode } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';

type RoleLandingPageProps = {
  title: ReactNode;
};

// Placeholder body for DashboardPage, its only consumer — real content
// replaces this once the dashboard has something to show.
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

export default RoleLandingPage;
