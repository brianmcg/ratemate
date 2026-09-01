import { Outlet } from 'react-router';
import { Header } from '@/components/Header';
import { Breadcrumbs } from '@/components/Breadcrumbs';

// Layout route: what does a logged-in page look like? No auth logic here —
// only ever mounted inside RequireAuth, which already guarantees that.
function AppShell() {
  return (
    <>
      <Header />
      <Breadcrumbs />
      <Outlet />
    </>
  );
}

export { AppShell };
