import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '@/lib/auth-context';
import Header from '@/components/AppShell/components/Header';
import { server } from '@tests/msw/server';

const meUrl = 'http://localhost:8080/v1/auth/me';
const logoutUrl = 'http://localhost:8080/v1/auth/logout';

function renderHeader() {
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
  const queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={['/dashboard']}>
          <Routes>
            <Route path="/dashboard" element={<Header />} />
            <Route path="/login" element={<p>Login screen</p>} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('Header', () => {
  it('shows the app name and the signed-in user name', async () => {
    renderHeader();

    expect(await screen.findByText('RateMate')).toBeInTheDocument();
    expect(await screen.findByText('Jane Header')).toBeInTheDocument();
  });

  it('opening the menu shows exactly one item, Log out', async () => {
    const user = userEvent.setup();
    renderHeader();

    await user.click(await screen.findByRole('button', { name: 'Jane Header' }));

    const items = await screen.findAllByRole('menuitem');
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent('Log out');
  });

  it('choosing Log out ends the session and navigates to /login', async () => {
    server.use(http.post(logoutUrl, () => new HttpResponse(null, { status: 204 })));
    const user = userEvent.setup();
    renderHeader();

    await user.click(await screen.findByRole('button', { name: 'Jane Header' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Log out' }));

    expect(await screen.findByText('Login screen')).toBeInTheDocument();
  });
});
