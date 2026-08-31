import { expect, test } from '@playwright/test';

const API = 'http://localhost:8080';
const password = 'correct horse battery staple';

// Each test registers a real account via the public API and never deletes it — apps/api has no
// HTTP-reachable account-deletion endpoint (tests/helpers.ts's resetState talks directly to the
// DB and isn't reachable from here). Accepted for now since test:e2e isn't wired into a shared
// CI database yet (see apps/web/CLAUDE.md's "When testing"); revisit if that changes.

test('logs in, restores the session on reload, and logs out', async ({ page, request }) => {
  const email = `e2e-${Date.now()}@example.com`;
  const name = 'E2E User';
  const registered = await request.post(`${API}/v1/auth/register`, {
    data: { email, name, password },
  });
  expect(registered.ok()).toBeTruthy();

  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();

  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('button', { name })).toBeVisible();

  // Reload restores the session through /auth/me rather than bouncing to /login.
  await page.reload();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('button', { name })).toBeVisible();

  // Log out lives behind the header's name dropdown, not a page-level button.
  await page.getByRole('button', { name }).click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('redirects a user away from the admin route', async ({ page, request }) => {
  const email = `e2e-guard-${Date.now()}@example.com`;
  expect(
    (
      await request.post(`${API}/v1/auth/register`, {
        data: { email, name: 'E2E Guard', password },
      })
    ).ok(),
  ).toBeTruthy();

  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  // RequireRole sends a 'user' session back to its own dashboard.
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/dashboard$/);
});

test('sends an anonymous visitor to the login page', async ({ page }) => {
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login$/);

  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
});
