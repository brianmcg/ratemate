import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '@/lib/auth-context';
import Breadcrumbs from '@/components/AppShell/components/Breadcrumbs';
import { server } from '@tests/msw/server';

const meUrl = 'http://localhost:8080/v1/auth/me';

function renderAt(entry: string) {
  server.use(
    http.get(meUrl, () =>
      HttpResponse.json({
        id: 'a3d2f6c0-52f1-4b4b-9b9b-2f4d6c0a1b2c',
        email: 'admin@example.com',
        name: 'Admin Jane',
        role: 'admin',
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
          <Breadcrumbs />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('Breadcrumbs', () => {
  it('shows a single, non-linked crumb on a top-level page', async () => {
    renderAt('/dashboard');

    const crumb = await screen.findByText('Dashboard');
    expect(crumb.closest('a')).toBeNull();
  });

  it('shows the full trail on a nested page, with only the last crumb not linked', async () => {
    renderAt('/admin/hotels');

    const adminCrumb = await screen.findByRole('link', { name: 'Admin' });
    expect(adminCrumb).toHaveAttribute('href', '/admin');

    const hotelsCrumb = screen.getByText('Hotels');
    expect(hotelsCrumb.closest('a')).toBeNull();
  });
});
