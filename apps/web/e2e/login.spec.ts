import { expect, test } from '@playwright/test';

const API = 'http://localhost:8080';
const password = 'correct horse battery staple';

test('logs in, restores the session on reload, and logs out', async ({ page, request }) => {
  const email = `e2e-${Date.now()}@example.com`;
  const registered = await request.post(`${API}/v1/auth/register`, {
    data: { email, password },
  });
  expect(registered.ok()).toBeTruthy();

  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();

  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();

  // Reload restores the session through /auth/me rather than bouncing to /login.
  await page.reload();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();

  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
});
