import { Outlet, useLocation } from 'react-router';
import Header from './components/Header';
import { buildBreadcrumbTrail } from './utils/buildBreadcrumbTrail';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import Translate from '@/components/common/Translate';

// Layout route: what does a logged-in page look like? No auth logic here —
// only ever mounted inside RequireAuth, which already guarantees that.
function AppShell() {
  const { pathname } = useLocation();
  const trail = buildBreadcrumbTrail(pathname);

  return (
    <>
      <Header />
      <Breadcrumbs
        items={trail.map((crumb) => ({
          key: crumb.path,
          label: <Translate i18nKey={crumb.titleKey} />,
          href: crumb.path,
        }))}
      />
      <Outlet />
    </>
  );
}

export default AppShell;
