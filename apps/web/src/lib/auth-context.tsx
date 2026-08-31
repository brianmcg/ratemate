import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { apiClient, raise, type Session as RawSession } from '@/lib/api';

export type Role = 'admin' | 'user';

// apps/api types `role` as `string`, not an enum — its schema doesn't declare
// one yet (auth.schema.ts, users.schema.ts). Narrowed here since the only
// writer, users.ts's CHECK constraint, permits exactly these two values.
export type Session = Omit<RawSession, 'role'> & { role: Role };

type AuthState =
  | { status: 'loading' }
  | { status: 'authenticated'; session: Session }
  | { status: 'unauthenticated' };

type AuthContextValue = AuthState & {
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;

    apiClient
      .GET('/v1/auth/me')
      .then(({ data, error }) => {
        if (cancelled) return;

        if (error) {
          setState({ status: 'unauthenticated' });
          return;
        }

        setState({ status: 'authenticated', session: data as Session });
      })
      .catch(() => {
        // No session to restore. Not an error the user needs to see.
        if (!cancelled) setState({ status: 'unauthenticated' });
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const login = async (email: string, password: string) => {
    const { data, error, response } = await apiClient.POST('/v1/auth/login', {
      body: { email, password },
    });

    if (error) raise(response.status, error);

    setState({ status: 'authenticated', session: data as Session });
  };

  const logout = async () => {
    if (state.status === 'authenticated') {
      try {
        await apiClient.POST('/v1/auth/logout', {
          headers: { 'X-CSRF-Token': state.session.csrfToken },
        });
      } catch {
        // The server may already consider the session gone; the client state
        // still needs to reflect logged-out either way.
      }
    }
    setState({ status: 'unauthenticated' });
  };

  return (
    <AuthContext.Provider value={{ ...state, login, logout }}>{children}</AuthContext.Provider>
  );
}

function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used within an AuthProvider');
  return value;
}

export { AuthProvider, useAuth };
