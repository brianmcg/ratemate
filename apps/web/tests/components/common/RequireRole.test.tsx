import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AuthProvider, type Role } from '@/lib/auth-context';
import RequireRole from '@/components/common/RequireRole';
import { server } from '@tests/msw/server';

const meUrl = 'http://localhost:8080/v1/auth/me';

function renderAs(role: Role, entry: '/dashboard' | '/admin') {
  server.use(
    http.get(meUrl, () =>
      HttpResponse.json({
        id: 'a3d2f6c0-52f1-4b4b-9b9b-2f4d6c0a1b2c',
        email: 'jane@example.com',
        name: 'Jane Header',
        role,
        hotelId: null,
        csrfToken: 'csrf-token',
      }),
    ),
  );
  const queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route
              path="/dashboard"
              element={
                <RequireRole role="user">
                  <p>Dashboard content</p>
                </RequireRole>
              }
            />
            <Route
              path="/admin"
              element={
                <RequireRole role="admin">
                  <p>Admin content</p>
                </RequireRole>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('RequireRole', () => {
  it('renders children when the session role matches', async () => {
    renderAs('user', '/dashboard');

    expect(await screen.findByText('Dashboard content')).toBeInTheDocument();
  });

  it('redirects a user session away from the admin route, to its own dashboard', async () => {
    renderAs('user', '/admin');

    expect(await screen.findByText('Dashboard content')).toBeInTheDocument();
  });

  it('redirects an admin session away from the user dashboard, to /admin', async () => {
    renderAs('admin', '/dashboard');

    expect(await screen.findByText('Admin content')).toBeInTheDocument();
  });
});
