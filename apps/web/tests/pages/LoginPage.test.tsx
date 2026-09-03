import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http } from 'msw';
import { MemoryRouter } from 'react-router';
import { ERROR_CODES } from 'schemas';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '@/lib/auth-context';
import LoginPage from '@/pages/LoginPage';
import { mockErrorResponse } from '@tests/msw/handlers';
import { server } from '@tests/msw/server';

// Matches the msw handlers' own default base URL.
const loginUrl = 'http://localhost:8080/v1/auth/login';

function renderLoginPage() {
  const queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={['/login']}>
          <LoginPage />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

async function submitLogin() {
  const user = userEvent.setup();
  // findBy waits out AuthProvider's initial GET /auth/me before the form exists.
  await user.type(await screen.findByLabelText('Email'), 'user@example.com');
  await user.type(screen.getByLabelText('Password'), 'wrong-password');
  await user.click(screen.getByRole('button', { name: 'Log in' }));
}

// Covers the three branches of errorMessageFor's table (spec's "Screens" section) that the
// Playwright E2E suite doesn't otherwise exercise — it only ever drives a real 401.
describe('LoginPage error mapping', () => {
  it('shows the invalid-credentials message for a 401', async () => {
    server.use(
      http.post(loginUrl, () => mockErrorResponse(401, ERROR_CODES.INVALID_CREDENTIALS, 'nope')),
    );
    renderLoginPage();
    await submitLogin();
    expect(await screen.findByText('Invalid email or password.')).toBeInTheDocument();
  });

  it('shows the rate-limit message for a 429', async () => {
    server.use(
      http.post(loginUrl, () =>
        mockErrorResponse(429, ERROR_CODES.RATE_LIMIT_EXCEEDED, 'slow down'),
      ),
    );
    renderLoginPage();
    await submitLogin();
    expect(
      await screen.findByText('Too many attempts. Try again in a few minutes.'),
    ).toBeInTheDocument();
  });

  it('shows a generic message for anything else', async () => {
    server.use(http.post(loginUrl, () => mockErrorResponse(500, ERROR_CODES.INTERNAL, 'boom')));
    renderLoginPage();
    await submitLogin();
    expect(await screen.findByText('Something went wrong. Try again.')).toBeInTheDocument();
  });
});
