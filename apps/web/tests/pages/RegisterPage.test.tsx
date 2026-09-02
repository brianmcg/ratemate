import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '@/lib/auth-context';
import RegisterPage from '@/pages/RegisterPage';
import { server } from '@tests/msw/server';

// Matches the msw handlers' own default base URL.
const registerUrl = 'http://localhost:8080/v1/auth/register';

function renderRegisterPage() {
  const queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={['/register']}>
          <RegisterPage />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

async function submitRegister(confirmPassword = 'password123', email = 'ada@example.com') {
  const user = userEvent.setup();
  // findBy waits out AuthProvider's initial GET /auth/me before the form exists.
  await user.type(await screen.findByLabelText('Name'), 'Ada Lovelace');
  await user.type(screen.getByLabelText('Email'), email);
  await user.type(screen.getByLabelText('Password'), 'password123');
  await user.type(screen.getByLabelText('Confirm password'), confirmPassword);
  await user.click(screen.getByRole('button', { name: 'Create account' }));
}

// Covers errorMessageFor's table (spec 0010's "Screens" section) that the Playwright E2E suite
// doesn't otherwise exercise.
describe('RegisterPage error mapping', () => {
  it('shows the invalid-request message for a 400', async () => {
    server.use(
      http.post(registerUrl, () =>
        HttpResponse.json({ code: 'FST_ERR_VALIDATION', message: 'bad body' }, { status: 400 }),
      ),
    );
    renderRegisterPage();
    await submitRegister();
    expect(await screen.findByText('Check the highlighted fields.')).toBeInTheDocument();
  });

  it('shows the email-taken message for a 409', async () => {
    server.use(
      http.post(registerUrl, () =>
        HttpResponse.json({ code: 'ERR_EMAIL_TAKEN', message: 'conflict' }, { status: 409 }),
      ),
    );
    renderRegisterPage();
    await submitRegister();
    expect(await screen.findByText('That email is already registered.')).toBeInTheDocument();
  });

  it('shows the rate-limit message for a 429', async () => {
    server.use(
      http.post(registerUrl, () =>
        HttpResponse.json({ code: 'ERR_RATE_LIMITED', message: 'slow down' }, { status: 429 }),
      ),
    );
    renderRegisterPage();
    await submitRegister();
    expect(
      await screen.findByText('Too many attempts. Try again in a few minutes.'),
    ).toBeInTheDocument();
  });

  it('shows a generic message for anything else', async () => {
    server.use(
      http.post(registerUrl, () =>
        HttpResponse.json({ code: 'ERR_INTERNAL', message: 'boom' }, { status: 500 }),
      ),
    );
    renderRegisterPage();
    await submitRegister();
    expect(await screen.findByText('Something went wrong. Try again.')).toBeInTheDocument();
  });

  // The form sets noValidate, so type="email" reports nothing: without the
  // schema's own rule this would post and come back as an unhelpful 400.
  it('refuses a malformed email with no request sent', async () => {
    server.use(
      http.post(registerUrl, () => {
        throw new Error('should not be called: a malformed email must be caught client-side');
      }),
    );
    renderRegisterPage();
    await submitRegister('password123', 'not-an-email');
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
  });

  // zod's own .email() accepted this one where apps/api answers 400, which is
  // why the rule is shared from `schemas` rather than restated per library.
  it('refuses an address the API would refuse, with no request sent', async () => {
    server.use(
      http.post(registerUrl, () => {
        throw new Error('should not be called: the API would refuse a@b-.com');
      }),
    );
    renderRegisterPage();
    await submitRegister('password123', 'a@b-.com');
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
  });

  // Padding is cleaned rather than refused, which is why the rule trims first.
  it('accepts a padded email, sending it trimmed', async () => {
    let sent: { email?: string } | undefined;
    server.use(
      http.post(registerUrl, async ({ request }) => {
        sent = (await request.json()) as { email?: string };
        return HttpResponse.json({ code: 'ERR_INTERNAL', message: 'boom' }, { status: 500 });
      }),
    );
    renderRegisterPage();
    await submitRegister('password123', '  ada@example.com  ');
    await screen.findByText('Something went wrong. Try again.');
    expect(sent?.email).toBe('ada@example.com');
  });

  it('refuses a mismatched confirm-password with no request sent', async () => {
    server.use(
      http.post(registerUrl, () => {
        throw new Error('should not be called: password mismatch must be caught client-side');
      }),
    );
    renderRegisterPage();
    await submitRegister('a-different-password');
    expect(await screen.findByText("Passwords don't match")).toBeInTheDocument();
  });
});
