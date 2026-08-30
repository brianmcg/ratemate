import { AuthProvider, useAuth } from '@/lib/auth-context';

// Temporary: proves GET /me fires on mount and session state updates. Replaced
// by real routing in Task 3 of tasks/plan.md.
function SessionStatus() {
  const auth = useAuth();

  if (auth.status === 'loading') return <p>loading…</p>;
  if (auth.status === 'unauthenticated') return <p>unauthenticated</p>;
  return (
    <p>
      authenticated as {auth.session.email} ({auth.session.role})
    </p>
  );
}

function App() {
  return (
    <AuthProvider>
      <div className="flex min-h-screen flex-col items-center justify-center">
        <SessionStatus />
      </div>
    </AuthProvider>
  );
}

export default App;
