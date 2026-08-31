import { Outlet } from 'react-router';
import { Header } from '@/components/Header';

// Layout route: what does a logged-in page look like? No auth logic here —
// only ever mounted inside RequireAuth, which already guarantees that.
function AppShell() {
  return (
    <>
      <Header />
      <Outlet />
    </>
  );
}

export { AppShell };
