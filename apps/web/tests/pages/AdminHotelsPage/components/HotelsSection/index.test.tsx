import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel, type UserEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { ERROR_CODES } from 'schemas';
import { describe, expect, it } from 'vitest';
import HotelsSection from '@/pages/AdminHotelsPage/components/HotelsSection';
import { mockErrorResponse } from '@tests/msw/handlers';
import { server } from '@tests/msw/server';

const apiUrl = 'http://localhost:8080/v1';

// Overrides are written flat, as a reader thinks of an account, and land in
// `attributes` — so a test says what it means without spelling the envelope.
const account = ({ id = 'u1', ...attributes }: Partial<Record<string, unknown>> = {}) => ({
  type: 'users',
  id,
  attributes: {
    email: 'owner@example.com',
    name: 'Owner One',
    role: 'user',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...attributes,
  },
  links: { self: `/v1/users/${String(id)}` },
});

const hotel = ({
  id = 'h1',
  ownerId = 'u1',
  ...attributes
}: Partial<Record<string, unknown>> = {}) => ({
  type: 'hotels',
  id,
  attributes: {
    name: 'Seaview',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...attributes,
  },
  relationships: {
    owner: {
      data: { type: 'users', id: ownerId },
      links: { related: `/v1/users/${String(ownerId)}` },
    },
  },
  links: { self: `/v1/hotels/${String(id)}` },
});

// What a write sends: the primary data of the document the client built.
type SentDocument = {
  data: {
    type: string;
    id?: string;
    attributes: Record<string, unknown>;
    relationships?: { owner: { data: { type: string; id: string } } };
  };
};

// A compound document: the rows, and each owner they point at exactly once.
function document(data: object | object[], included: object[] = []) {
  return { data, ...(included.length > 0 && { included }) };
}

// A collection additionally carries its own links. `next: null` is one page,
// which is what these tests are about; paging itself is covered in lib tests.
function collection(data: object[], included: object[] = [], next: string | null = null) {
  return { ...document(data, included), links: { self: '/v1/hotels', next } };
}

// The owner column is rendered from the hotel's own response, so the request
// MUST ask for it. Captured here rather than asserted per test.
let hotelsRequestUrl: string | undefined;

function mockLists(
  hotels: object[],
  users: object[],
  owners = hotels.length > 0 ? [account()] : [],
  usersNext: string | null = null,
) {
  hotelsRequestUrl = undefined;
  server.use(
    http.get(`${apiUrl}/hotels`, ({ request }) => {
      hotelsRequestUrl = request.url;
      return HttpResponse.json(collection(hotels, owners));
    }),
    http.get(`${apiUrl}/users`, () => HttpResponse.json(collection(users, [], usersNext))),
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

// Fills and submits the "Add hotel" form for the 'New Owner (new@example.com)'
// account every caller mocks into the users list. Shared by the create test
// and the two error-mapping tests below, which differ only in what the mocked
// POST answers.
async function fillAndSubmitNewHotelForm(user: UserEvent) {
  await user.click(await screen.findByRole('button', { name: 'Add hotel' }));
  await user.type(await screen.findByLabelText('Name'), 'Hillside');
  await user.click(screen.getByRole('combobox'));
  await user.click(await screen.findByText('New Owner (new@example.com)'));
  await user.click(screen.getByRole('button', { name: 'Save' }));
}

describe('HotelsSection', () => {
  // The accounts list — which the form's owner picker loads — carries a
  // different name for the same id, so this fails if the table goes back to
  // merging that list in rather than reading the owner the hotel came with.
  it("lists hotels with the owner embedded in the hotel's own response", async () => {
    mockLists([hotel()], [account({ name: 'From The Accounts List' })]);
    renderSection();

    expect(await screen.findByText('Seaview')).toBeInTheDocument();
    expect(await screen.findByText('owner@example.com')).toBeInTheDocument();
    expect(screen.queryByText('From The Accounts List')).not.toBeInTheDocument();
    expect(hotelsRequestUrl).toContain('include=owner');
  });

  // One presentation wherever an owner appears — the same three facts the
  // picker's options show, so a row found by a role search explains itself.
  it('shows the owner by email, name and stored role', async () => {
    mockLists([hotel()], []);
    renderSection();

    expect(await screen.findByText('owner@example.com')).toBeInTheDocument();
    expect(await screen.findByText('Owner One · user')).toBeInTheDocument();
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

  // Reaching the end of the table is what asks for the next page. The observer
  // stub in tests/setup.ts reports the control as visible the moment it mounts,
  // which is what a list scrolled to its end looks like.
  it('loads the next page when the end of the table comes into view', async () => {
    const second = '/v1/hotels?include=owner&page%5Bcursor%5D=next';
    server.use(
      http.get(`${apiUrl}/hotels`, ({ request }) =>
        HttpResponse.json(
          request.url.includes('page%5Bcursor%5D')
            ? collection([hotel({ id: 'h2', name: 'Hillside' })], [account()])
            : collection([hotel()], [account()], second),
        ),
      ),
      http.get(`${apiUrl}/users`, () => HttpResponse.json(collection([account()]))),
    );
    renderSection();

    expect(await screen.findByText('Seaview')).toBeInTheDocument();
    expect(await screen.findByText('Hillside')).toBeInTheDocument();
    // The last page says there is no more, so the control goes away with it.
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
    });
  });

  it('creates a hotel for the selected owner', async () => {
    mockLists([], [account({ id: 'u2', name: 'New Owner', email: 'new@example.com' })]);
    let sent: SentDocument | undefined;
    server.use(
      http.post(`${apiUrl}/hotels`, async ({ request }) => {
        sent = (await request.json()) as SentDocument;
        const ownerId = sent.data.relationships?.owner.data.id;
        return HttpResponse.json(
          document(hotel({ id: 'h2', ownerId, ...sent.data.attributes }), [
            account({ id: ownerId, name: 'New Owner' }),
          ]),
          { status: 201 },
        );
      }),
    );
    const user = userEvent.setup();
    renderSection();

    await fillAndSubmitNewHotelForm(user);

    await waitFor(() => {
      // The owner is linkage, which is where JSON:API puts a foreign key.
      expect(sent).toMatchObject({
        data: {
          type: 'hotels',
          attributes: { name: 'Hillside' },
          relationships: { owner: { data: { type: 'users', id: 'u2' } } },
        },
      });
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

    await fillAndSubmitNewHotelForm(user);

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

    await fillAndSubmitNewHotelForm(user);

    expect(await screen.findByText('That account already owns a hotel.')).toBeInTheDocument();
  });

  it('edits a hotel, pre-filling its current values', async () => {
    mockLists([hotel()], [account()]);
    let sent: SentDocument | undefined;
    server.use(
      http.patch(`${apiUrl}/hotels/h1`, async ({ request }) => {
        sent = (await request.json()) as SentDocument;
        return HttpResponse.json(document(hotel(sent.data.attributes)));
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
      // An update names the hotel it addresses, as the specification requires.
      expect(sent).toMatchObject({
        data: {
          type: 'hotels',
          id: 'h1',
          attributes: { name: 'Seaview Renamed' },
          relationships: { owner: { data: { type: 'users', id: 'u1' } } },
        },
      });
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

describe('filtering the hotels table', () => {
  it('asks the server for the text typed into the name box', async () => {
    mockLists([hotel()], [account()]);
    const user = userEvent.setup();
    renderSection();

    await user.type(await screen.findByLabelText('Filter by Name'), 'Sea');

    await waitFor(() => {
      expect(hotelsRequestUrl).toContain('filter%5Bname%5D=Sea');
    });
    // The include travels with it: the table still renders the owner's name.
    expect(hotelsRequestUrl).toContain('include=owner');
  });

  // The box belongs under its heading, inside the same cell. Beside it, in a
  // `h-10 whitespace-nowrap` header, it sat on the heading's line and spilled
  // over the column to its right.
  it('puts the column name above its filter box', async () => {
    mockLists([hotel()], [account()]);
    renderSection();

    const box = await screen.findByLabelText('Filter by Name');
    const cell = box.closest('th');

    expect(cell).not.toBeNull();
    expect(box).toHaveAttribute('placeholder', 'Search…');
    // The heading is in the same cell, and reading order puts it above the box.
    expect(cell?.textContent?.startsWith('Name')).toBe(true);
  });

  // The owner is a relationship, not a column of this table, and /v1/hotels
  // offers no filter for one — see spec 0020.
  it('offers no filter on the owner column', async () => {
    mockLists([hotel()], [account()]);
    renderSection();

    expect(await screen.findByLabelText('Filter by Name')).toBeInTheDocument();
    expect(screen.queryByLabelText('Filter by Owner')).not.toBeInTheDocument();
  });
});
