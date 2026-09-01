import { useAuth } from '@/lib/auth-context';
import { HotelsSection } from '@/components/admin/HotelsSection';

function AdminHotelsPage() {
  const auth = useAuth();

  // Unreachable outside RequireRole, which RequireAuth already guarantees
  // authenticated.
  if (auth.status !== 'authenticated') return null;

  return (
    <div className="flex flex-col gap-6 p-6">
      <HotelsSection csrfToken={auth.session.csrfToken} />
    </div>
  );
}

export default AdminHotelsPage;
