import { useAuth } from '@/lib/auth-context';
import { UsersSection } from '@/components/admin/UsersSection';

function AdminUsersPage() {
  const auth = useAuth();

  // Unreachable outside RequireRole, which RequireAuth already guarantees
  // authenticated.
  if (auth.status !== 'authenticated') return null;

  return (
    <div className="flex flex-col gap-6 p-6">
      <UsersSection csrfToken={auth.session.csrfToken} />
    </div>
  );
}

export default AdminUsersPage;
