import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';

export type Role = 'admin' | 'user';

export type Session = {
  id: string;
  email: string;
  role: Role;
  hotelId: string | null;
  csrfToken: string;
};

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

    api
      .get<Session>('/auth/me')
      .then((session) => {
        if (!cancelled) setState({ status: 'authenticated', session });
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
    const session = await api.post<Session>('/auth/login', { email, password });
    setState({ status: 'authenticated', session });
  };

  const logout = async () => {
    if (state.status === 'authenticated') {
      try {
        await api.post('/auth/logout', undefined, state.session.csrfToken);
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
