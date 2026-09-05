import { createContext, useContext, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { API_VERSION, type LoginBody, type RegisterBody, type Session } from 'schemas';
import { api } from '@/lib/api';

export type { Session };
export type Role = Session['role'];

const AUTH_PATH = `/${API_VERSION}/auth`;

const sessionKey = ['session'] as const;

type AuthState =
  | { status: 'loading' }
  | { status: 'authenticated'; session: Session }
  | { status: 'unauthenticated' };

type AuthContextValue = AuthState & {
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, name: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const { data: session, isPending } = useQuery({
    queryKey: sessionKey,
    // Resolves with null rather than rejecting: having no session to restore is
    // the ordinary logged-out case, not an error the user needs to see.
    queryFn: async (): Promise<Session | null> => {
      try {
        return await api.get<Session>(`${AUTH_PATH}/me`);
      } catch {
        return null;
      }
    },
    // The session changes only through login and logout, and both write the
    // cache themselves. Without this it would refetch on every window refocus.
    staleTime: Infinity,
  });

  const loginMutation = useMutation({
    mutationFn: (credentials: LoginBody) => api.post<Session>(`${AUTH_PATH}/login`, credentials),
    onSuccess: (loggedIn) => queryClient.setQueryData(sessionKey, loggedIn),
  });

  const registerMutation = useMutation({
    mutationFn: (payload: RegisterBody) => api.post<Session>(`${AUTH_PATH}/register`, payload),
    onSuccess: (registered) => queryClient.setQueryData(sessionKey, registered),
  });

  const logoutMutation = useMutation({
    mutationFn: (csrfToken: string) => api.post(`${AUTH_PATH}/logout`, undefined, csrfToken),
  });

  const state: AuthState = isPending
    ? { status: 'loading' }
    : session
      ? { status: 'authenticated', session }
      : { status: 'unauthenticated' };

  const login = async (email: string, password: string) => {
    await loginMutation.mutateAsync({ email, password });
  };

  const register = async (email: string, name: string, password: string) => {
    await registerMutation.mutateAsync({ email, name, password });
  };

  const logout = async () => {
    if (state.status === 'authenticated') {
      try {
        await logoutMutation.mutateAsync(state.session.csrfToken);
      } catch {
        // The server may already consider the session gone; the client state
        // still needs to reflect logged-out either way.
      }
    }
    queryClient.setQueryData(sessionKey, null);
  };

  return (
    <AuthContext.Provider value={{ ...state, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used within an AuthProvider');
  return value;
}

export { AuthProvider, useAuth };
