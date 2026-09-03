import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { ERROR_CODES } from 'schemas';
import { describe, expect, it } from 'vitest';
import HotelsSection from '@/pages/AdminHotelsPage/components/HotelsSection';
import { mockErrorResponse } from '@tests/msw/handlers';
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
  owner: { id: 'u1', name: 'Owner One', email: 'owner@example.com', role: 'user' },
  name: 'Seaview',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

// The wire shape: every row, and nothing else.
function list<T>(items: T[]) {
  return { items };
}

function mockLists(hotels: object[], users: object[]) {
  server.use(
    http.get(`${apiUrl}/hotels`, () => HttpResponse.json(list(hotels))),
    http.get(`${apiUrl}/users`, () => HttpResponse.json(list(users))),
  );
}

function renderSection() {
  const queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <HotelsSection csrfToken="csrf-token" />
    </QueryClientProvider>,
  );
}

describe('HotelsSection', () => {
  // The accounts list — which the form's owner picker loads — carries a
  // different name for the same id, so this fails if the table goes back to
  // merging that list in rather than reading the owner the hotel came with.
  it("lists hotels with the owner name embedded in the hotel's own response", async () => {
    mockLists([hotel()], [account({ name: 'From The Accounts List' })]);
    renderSection();

    expect(await screen.findByText('Seaview')).toBeInTheDocument();
    expect(await screen.findByText('Owner One')).toBeInTheDocument();
    expect(screen.queryByText('From The Accounts List')).not.toBeInTheDocument();
  });

  // 100 was the old page size the client asked for. An account past it used
  // to be unreachable in this picker; a choice absent from it now means the
  // account does not exist, not that the list stopped short of it.
  it('offers an owner well past what the old page size would have held', async () => {
    const accounts = Array.from({ length: 120 }, (_, index) =>
      account({ id: `u${index}`, name: `Account ${index}`, email: `account${index}@example.com` }),
    );
    mockLists([], accounts);
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Add hotel' }));
    await user.click(screen.getByRole('combobox'));

    expect(await screen.findByText('Account 119 (account119@example.com)')).toBeInTheDocument();
  });

  it('creates a hotel for the selected owner', async () => {
    mockLists([], [account({ id: 'u2', name: 'New Owner', email: 'new@example.com' })]);
    let receivedBody: Record<string, unknown> | undefined;
    server.use(
      http.post(`${apiUrl}/hotels`, async ({ request }) => {
        receivedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          {
            ...hotel(),
            id: 'h2',
            owner: { ...hotel().owner, id: receivedBody.ownerId, name: 'New Owner' },
            name: receivedBody.name,
          },
          { status: 201 },
        );
      }),
    );
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Add hotel' }));
    await user.type(await screen.findByLabelText('Name'), 'Hillside');
    await user.click(screen.getByRole('combobox'));
    await user.click(await screen.findByText('New Owner (new@example.com)'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(receivedBody).toMatchObject({ name: 'Hillside', ownerId: 'u2' });
    });
  });

  // The two branches errorMessageFor keys off ERROR_CODES rather than a
  // literal — this fails if either code drifts from what apps/api sends.
  //
  // pointerEventsCheck is disabled for both: the preceding tests in this file
  // each unmount with a Select or Dialog still open (spec 0017's page-size
  // probe never closes its popup; a failed submit here leaves this one's own
  // dialog open by design), and jsdom carries the resulting pointer-events
  // lock across the unmount rather than releasing it — an artifact of the
  // test harness, not of the app.
  it('shows the owner-not-found message for ERR_USER_NOT_FOUND', async () => {
    mockLists([], [account({ id: 'u2', name: 'New Owner', email: 'new@example.com' })]);
    server.use(
      http.post(`${apiUrl}/hotels`, () =>
        mockErrorResponse(404, ERROR_CODES.USER_NOT_FOUND, 'User not found'),
      ),
    );
    const user = userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Add hotel' }));
    await user.type(await screen.findByLabelText('Name'), 'Hillside');
    await user.click(screen.getByRole('combobox'));
    await user.click(await screen.findByText('New Owner (new@example.com)'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('That owner no longer exists.')).toBeInTheDocument();
  });

  it('shows the already-owned message for ERR_HOTEL_ALREADY_OWNED', async () => {
    mockLists([], [account({ id: 'u2', name: 'New Owner', email: 'new@example.com' })]);
    server.use(
      http.post(`${apiUrl}/hotels`, () =>
        mockErrorResponse(409, ERROR_CODES.HOTEL_ALREADY_OWNED, 'This account already has a hotel'),
      ),
    );
    const user = userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Add hotel' }));
    await user.type(await screen.findByLabelText('Name'), 'Hillside');
    await user.click(screen.getByRole('combobox'));
    await user.click(await screen.findByText('New Owner (new@example.com)'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('That account already owns a hotel.')).toBeInTheDocument();
  });

  it('edits a hotel, pre-filling its current values', async () => {
    mockLists([hotel()], [account()]);
    let receivedBody: Record<string, unknown> | undefined;
    server.use(
      http.patch(`${apiUrl}/hotels/h1`, async ({ request }) => {
        receivedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ ...hotel(), name: receivedBody.name });
      }),
    );
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const nameInput = await screen.findByLabelText('Name');
    expect(nameInput).toHaveValue('Seaview');
    await user.clear(nameInput);
    await user.type(nameInput, 'Seaview Renamed');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(receivedBody).toMatchObject({ name: 'Seaview Renamed', ownerId: 'u1' });
    });
  });

  it('deletes a hotel only after the confirmation dialog is accepted', async () => {
    mockLists([hotel()], [account()]);
    let deleteCalled = false;
    server.use(
      http.delete(`${apiUrl}/hotels/h1`, () => {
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

  it('shows an empty message instead of the table when there are no hotels', async () => {
    mockLists([], []);
    renderSection();

    expect(await screen.findByText('No hotels yet.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
