import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '@/lib/auth-context';
import { RequireAuth } from '@/components/RequireAuth';
import { server } from '@tests/msw/server';

const meUrl = 'http://localhost:8080/v1/auth/me';

function renderProtected() {
  const queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={['/dashboard']}>
          <Routes>
            <Route element={<RequireAuth />}>
              <Route path="/dashboard" element={<p>Protected content</p>} />
            </Route>
            <Route path="/login" element={<p>Login screen</p>} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('RequireAuth', () => {
  it('shows the loading screen while the session is being read', () => {
    renderProtected();

    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });

  it('redirects an unauthenticated visitor to /login', async () => {
    // The default msw handler already answers 401 for GET /auth/me.
    renderProtected();

    expect(await screen.findByText('Login screen')).toBeInTheDocument();
  });

  it('renders its nested route once authenticated', async () => {
    server.use(
      http.get(meUrl, () =>
        HttpResponse.json({
          id: 'a3d2f6c0-52f1-4b4b-9b9b-2f4d6c0a1b2c',
          email: 'jane@example.com',
          name: 'Jane Header',
          role: 'user',
          hotelId: null,
          csrfToken: 'csrf-token',
        }),
      ),
    );

    renderProtected();

    expect(await screen.findByText('Protected content')).toBeInTheDocument();
  });
});
