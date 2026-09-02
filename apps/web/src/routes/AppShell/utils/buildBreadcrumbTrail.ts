import type { ParseKeys } from 'i18next';

export type BreadcrumbRouteCrumb = { path: string; titleKey: ParseKeys };

// One entry per route that should appear in a trail, parent-first. A nested
// page's trail is built by matching every prefix here in order, so adding a
// route is one line rather than a per-page breadcrumb declaration.
const ROUTE_CRUMBS: BreadcrumbRouteCrumb[] = [
  { path: '/dashboard', titleKey: 'dashboard.title' },
  { path: '/admin', titleKey: 'admin.title' },
  { path: '/admin/hotels', titleKey: 'admin.hotels.title' },
  { path: '/admin/users', titleKey: 'admin.users.title' },
];

export function buildBreadcrumbTrail(pathname: string): BreadcrumbRouteCrumb[] {
  return ROUTE_CRUMBS.filter(
    (crumb) => pathname === crumb.path || pathname.startsWith(`${crumb.path}/`),
  );
}
