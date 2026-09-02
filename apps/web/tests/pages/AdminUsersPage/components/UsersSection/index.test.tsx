import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import UsersSection from '@/pages/AdminUsersPage/components/UsersSection';
import { server } from '@tests/msw/server';

const apiUrl = 'http://localhost:8080/v1';

const account = (overrides: Partial<Record<string, unknown>> = {}) => ({
  id: 'u1',
  email: 'owner@example.com',
  name: 'Owner One',
  role: 'user',
  hotelId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const hotel = (overrides: Partial<Record<string, unknown>> = {}) => ({
  id: 'h1',
  ownerId: 'u1',
  name: 'Seaview',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

function page<T>(items: T[]) {
  return { items, nextCursor: null, hasMore: false, total: items.length };
}

function mockLists(users: object[], hotels: object[] = []) {
  server.use(
    http.get(`${apiUrl}/users`, () => HttpResponse.json(page(users))),
    http.get(`${apiUrl}/hotels`, () => HttpResponse.json(page(hotels))),
  );
}

function renderSection() {
  const queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <UsersSection csrfToken="csrf-token" />
    </QueryClientProvider>,
  );
}

describe('UsersSection', () => {
  it('lists users with their role and hotel', async () => {
    mockLists([account({ hotelId: 'h1' })], [hotel()]);
    renderSection();

    expect(await screen.findByText('Owner One')).toBeInTheDocument();
    expect(await screen.findByText('owner@example.com')).toBeInTheDocument();
    expect(await screen.findByText('User')).toBeInTheDocument();
    expect(await screen.findByText('Seaview')).toBeInTheDocument();
  });

  it('shows a placeholder when a user owns no hotel', async () => {
    mockLists([account({ hotelId: null })]);
    renderSection();

    expect(await screen.findByText('—')).toBeInTheDocument();
  });

  it('creates a user with the selected role', async () => {
    mockLists([]);
    let receivedBody: Record<string, unknown> | undefined;
    server.use(
      http.post(`${apiUrl}/users`, async ({ request }) => {
        receivedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          {
            ...account(),
            id: 'u2',
            email: receivedBody.email,
            name: receivedBody.name,
            role: receivedBody.role,
          },
          { status: 201 },
        );
      }),
    );
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Add user' }));
    await user.type(await screen.findByLabelText('Name'), 'New Person');
    await user.type(screen.getByLabelText('Email'), 'new@example.com');
    await user.type(screen.getByLabelText('Password'), 'a good password');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(receivedBody).toMatchObject({
        email: 'new@example.com',
        name: 'New Person',
        password: 'a good password',
        role: 'user',
      });
    });
  });

  it('edits a user without sending a password when left blank', async () => {
    mockLists([account()]);
    let receivedBody: Record<string, unknown> | undefined;
    server.use(
      http.patch(`${apiUrl}/users/u1`, async ({ request }) => {
        receivedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ ...account(), name: receivedBody.name });
      }),
    );
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const nameInput = await screen.findByLabelText('Name');
    await user.clear(nameInput);
    await user.type(nameInput, 'Renamed Owner');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(receivedBody).toMatchObject({ name: 'Renamed Owner' });
      expect(receivedBody).not.toHaveProperty('password');
    });
  });

  it('deletes a user only after the confirmation dialog is accepted', async () => {
    mockLists([account()]);
    let deleteCalled = false;
    server.use(
      http.delete(`${apiUrl}/users/u1`, () => {
        deleteCalled = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Delete' }));

    const dialog = await screen.findByRole('dialog');
    expect(deleteCalled).toBe(false);

    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(deleteCalled).toBe(true));
  });

  it('shows an empty message instead of the table when there are no users', async () => {
    mockLists([]);
    renderSection();

    expect(await screen.findByText('No users yet.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
