import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AuthProvider, type Role } from '@/lib/auth-context';
import { RoleLandingPage } from '@/components/RoleLandingPage';
import { server } from '@tests/msw/server';

// Matches the msw handlers' own default base URL.
const meUrl = 'http://localhost:8080/v1/auth/me';

function renderAs(role: Role) {
  server.use(
    http.get(meUrl, () =>
      HttpResponse.json({
        id: 'a3d2f6c0-52f1-4b4b-9b9b-2f4d6c0a1b2c',
        email: 'bob@example.com',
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
        <MemoryRouter initialEntries={['/dashboard']}>
          <RoleLandingPage title="Dashboard" />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

// Covers the spec's role-display-label map (0008-role-display-labels.md): the raw
// session role must never reach the rendered text, only its translated label.
describe('RoleLandingPage role label', () => {
  it('shows the Administrator label for an admin session', async () => {
    renderAs('admin');
    expect(
      await screen.findByText(/Signed in as bob@example\.com \(Administrator\)/),
    ).toBeInTheDocument();
  });

  it('shows the User label for a user session', async () => {
    renderAs('user');
    expect(await screen.findByText(/Signed in as bob@example\.com \(User\)/)).toBeInTheDocument();
  });
});
