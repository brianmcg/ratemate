import { Link } from 'react-router';
import type { ParseKeys } from 'i18next';
import { useAuth } from '@/lib/auth-context';
import Translate from '@/components/common/Translate';

// Each admin resource gets its own route (/admin/hotels, /admin/users) rather
// than piling every section onto this page — this hub just picks one.
const RESOURCES: { to: string; titleKey: ParseKeys; descriptionKey: ParseKeys }[] = [
  {
    to: '/admin/hotels',
    titleKey: 'admin.hotels.title',
    descriptionKey: 'admin.nav.hotelsDescription',
  },
  {
    to: '/admin/users',
    titleKey: 'admin.users.title',
    descriptionKey: 'admin.nav.usersDescription',
  },
];

function AdminPage() {
  const auth = useAuth();

  // Unreachable outside RequireRole, which RequireAuth already guarantees
  // authenticated.
  if (auth.status !== 'authenticated') return null;

  return (
    <div className="flex flex-col gap-6 p-6">
      <h1 className="text-2xl font-semibold">
        <Translate i18nKey="admin.title" />
      </h1>
      <nav className="flex flex-col gap-3">
        {RESOURCES.map((resource) => (
          <Link
            key={resource.to}
            to={resource.to}
            className="flex flex-col gap-1 rounded-lg border border-input p-4 transition-colors hover:bg-muted"
          >
            <span className="font-medium">
              <Translate i18nKey={resource.titleKey} />
            </span>
            <span className="text-sm text-muted-foreground">
              <Translate i18nKey={resource.descriptionKey} />
            </span>
          </Link>
        ))}
      </nav>
    </div>
  );
}

export default AdminPage;
