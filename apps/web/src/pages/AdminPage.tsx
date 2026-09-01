import { useAuth } from '@/lib/auth-context';
import { HotelsSection } from '@/components/admin/HotelsSection';
import { UsersSection } from '@/components/admin/UsersSection';
import { Translate } from '@/i18n/Translate';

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
      <HotelsSection csrfToken={auth.session.csrfToken} />
      <UsersSection csrfToken={auth.session.csrfToken} />
    </div>
  );
}

export default AdminPage;
