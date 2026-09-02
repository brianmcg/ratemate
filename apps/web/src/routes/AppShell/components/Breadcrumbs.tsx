import { Fragment } from 'react';
import { Link, useLocation } from 'react-router';
import type { ParseKeys } from 'i18next';
import Translate from '@/components/common/Translate';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';

// One entry per route that should appear in a trail, parent-first. A nested
// page's trail is built by matching every prefix here in order, so adding a
// route is one line rather than a per-page breadcrumb declaration.
const ROUTE_CRUMBS: { path: string; titleKey: ParseKeys }[] = [
  { path: '/dashboard', titleKey: 'dashboard.title' },
  { path: '/admin', titleKey: 'admin.title' },
  { path: '/admin/hotels', titleKey: 'admin.hotels.title' },
  { path: '/admin/users', titleKey: 'admin.users.title' },
];

// Unreachable outside AppShell, which RequireAuth already guarantees authenticated.
function Breadcrumbs() {
  const { pathname } = useLocation();
  const trail = ROUTE_CRUMBS.filter(
    (crumb) => pathname === crumb.path || pathname.startsWith(`${crumb.path}/`),
  );

  if (trail.length === 0) return null;

  return (
    <div className="border-b px-4 py-2">
      <Breadcrumb>
        <BreadcrumbList>
          {trail.map((crumb, index) => {
            const isLast = index === trail.length - 1;

            return (
              <Fragment key={crumb.path}>
                <BreadcrumbItem>
                  {isLast ? (
                    <BreadcrumbPage>
                      <Translate i18nKey={crumb.titleKey} />
                    </BreadcrumbPage>
                  ) : (
                    <BreadcrumbLink render={<Link to={crumb.path} />}>
                      <Translate i18nKey={crumb.titleKey} />
                    </BreadcrumbLink>
                  )}
                </BreadcrumbItem>
                {!isLast && <BreadcrumbSeparator />}
              </Fragment>
            );
          })}
        </BreadcrumbList>
      </Breadcrumb>
    </div>
  );
}

export default Breadcrumbs;
