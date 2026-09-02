import { describe, expect, it } from 'vitest';
import { buildBreadcrumbTrail } from '@/routes/AppShell/utils/buildBreadcrumbTrail';

describe('buildBreadcrumbTrail', () => {
  it('returns an empty trail for a path with no matching route', () => {
    expect(buildBreadcrumbTrail('/login')).toEqual([]);
  });

  it('returns a single-entry trail for a top-level page', () => {
    expect(buildBreadcrumbTrail('/dashboard')).toEqual([
      { path: '/dashboard', titleKey: 'dashboard.title' },
    ]);
  });

  it('returns the full ancestor trail for a nested page', () => {
    expect(buildBreadcrumbTrail('/admin/hotels')).toEqual([
      { path: '/admin', titleKey: 'admin.title' },
      { path: '/admin/hotels', titleKey: 'admin.hotels.title' },
    ]);
  });
});
