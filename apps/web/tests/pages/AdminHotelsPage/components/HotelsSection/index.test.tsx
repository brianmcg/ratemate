import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel, type UserEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { ERROR_CODES, PAGE_SIZE_DEFAULT } from 'schemas';
import { describe, expect, it } from 'vitest';
import HotelsSection from '@/pages/AdminHotelsPage/components/HotelsSection';
import { pinListsToTop } from '@tests/intersection';
import { collectionDocument, mockErrorResponse } from '@tests/msw/handlers';
import { server } from '@tests/msw/server';

const apiUrl = 'http://localhost:8080/v1';

type AccountFixture = {
  type: 'users';
  id: string;
  attributes: {
    email: string;
    name: string;
    role: string;
    createdAt: string;
    updatedAt: string;
  };
  links: { self: string };
};

// Overrides are written flat, as a reader thinks of an account, and land in
// `attributes` — so a test says what it means without spelling the envelope.
const account = ({
  id = 'u1',
  ...attributes
}: Partial<AccountFixture['attributes']> & { id?: string } = {}): AccountFixture => ({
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
  links: { self: `/v1/users/${id}` },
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
  return collectionDocument(data, { self: '/v1/hotels', included, next });
}

// The owner column is rendered from the hotel's own response, so the request
// MUST ask for it. Captured here rather than asserted per test.
let hotelsRequestUrl: string | undefined;

// Every query the picker sent, so a test can assert what it asked for rather
// than only what it rendered.
let usersRequestUrls: string[] = [];

// The accounts handler answers the way `apps/api` answers: `filter[q]` matched
// against email, name and role, and at most PAGE_SIZE rows per page with a
// `links.next` carrying the rest. A fixture that answered a whole collection at
// once would pass while the real client saw one page — the defect spec 0021 was
// written for.
//
// `filter[unassigned]` is deliberately NOT modelled: eligibility is a predicate
// over the hotels table, which this fixture does not hold, so a caller passes
// the already-eligible set and `apps/api`'s own tests are what pin the
// anti-join. What the picker MUST do is ask for it, which is asserted from
// `usersRequestUrls` rather than inferred from these rows.
const PAGE_SIZE = PAGE_SIZE_DEFAULT;

function pageOfAccounts(url: URL, all: AccountFixture[]) {
  const term = url.searchParams.get('filter[q]');
  const matched =
    term === null
      ? all
      : all.filter((row) =>
          [row.attributes.email, row.attributes.name, row.attributes.role].some((field) =>
            field.toLowerCase().includes(term.toLowerCase()),
          ),
        );
  const start = Number(url.searchParams.get('page[cursor]') ?? '0');
  const rows = matched.slice(start, start + PAGE_SIZE);
  const after = start + PAGE_SIZE;
  // The request's own query with the cursor moved on, which is what
  // `collectionLinks` does server-side. Spelling the parameters out instead
  // would let a link claim a filter the request never carried.
  const nextQuery = new URLSearchParams(url.search);
  nextQuery.set('page[cursor]', String(after));
  const next = after < matched.length ? `${url.pathname}?${nextQuery.toString()}` : null;

  return collectionDocument(rows, { self: url.pathname, next });
}

function mockLists(
  hotels: object[],
  users: AccountFixture[],
  owners = hotels.length > 0 ? [account()] : [],
) {
  hotelsRequestUrl = undefined;
  usersRequestUrls = [];
  server.use(
    http.get(`${apiUrl}/hotels`, ({ request }) => {
      hotelsRequestUrl = request.url;
      return HttpResponse.json(collection(hotels, owners));
    }),
    http.get(`${apiUrl}/users`, ({ request }) => {
      usersRequestUrls.push(request.url);
      return HttpResponse.json(pageOfAccounts(new URL(request.url), users));
    }),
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
  await user.type(screen.getByLabelText('Owner'), 'new@example.com');
  await user.click(await screen.findByRole('option', { name: /new@example\.com/ }));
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

  // The account is on page 5 of a paging mock, so it is unreachable without
  // asking the server. The predecessor of this test mocked 120 rows in one
  // page — a response `apps/api` cannot send, since PAGE_SIZE_MAX is 100 — and
  // so passed while the picker only ever read one page. See spec 0021.
  //
  // The list is pinned to its top, which is what makes this a test of the
  // search: left free to page, the picker walks all five pages on its own and
  // account119 renders with nothing typed at all.
  it('reaches an account far past the first page by typing', async () => {
    const accounts = Array.from({ length: 120 }, (_, index) =>
      account({ id: `u${index}`, name: `Account ${index}`, email: `account${index}@example.com` }),
    );
    mockLists([], accounts);
    pinListsToTop();
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Add hotel' }));
    await user.type(screen.getByLabelText('Owner'), 'account119@');

    expect(
      await screen.findByRole('option', { name: /account119@example\.com/ }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(usersRequestUrls.some((url) => url.includes('filter%5Bq%5D=account119%40'))).toBe(
        true,
      );
    });
    // No request carried a cursor, so the row came back from the filter rather
    // than from the fifth page of an unfiltered read.
    expect(usersRequestUrls.every((url) => !url.includes('page%5Bcursor%5D'))).toBe(true);
  });

  // The other way past the first page, and the complement of the test above:
  // nothing is typed, and the list is scrolled instead. Every list is scrolled
  // to its end unless a test pins it, so the sentinel reports visible as soon
  // as it mounts and the picker follows `links.next` to the last page.
  it('follows links.next until every eligible account is loaded', async () => {
    const accounts = Array.from({ length: 60 }, (_, index) =>
      account({ id: `u${index}`, name: `Account ${index}`, email: `account${index}@example.com` }),
    );
    mockLists([], accounts);
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Add hotel' }));
    await user.click(screen.getByLabelText('Owner'));

    // Page 3 of 3, reached with nothing typed.
    expect(
      await screen.findByRole('option', { name: /account59@example\.com/ }),
    ).toBeInTheDocument();
  });

  // The server matches name, email and role; an option is labelled by email
  // alone. So a row matched on its name carries a label that does not contain
  // the term — and the combobox's own filtering, left on, would drop it. This
  // is what `filter={null}` protects.
  it('keeps a row the server matched on a column the option label does not show', async () => {
    mockLists([], [account({ id: 'u9', name: 'Zara Quinn', email: 'zq@example.com' })]);
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Add hotel' }));
    await user.type(screen.getByLabelText('Owner'), 'Zara');

    expect(await screen.findByRole('option', { name: /zq@example\.com/ })).toBeInTheDocument();
  });

  // The eligibility filter is the server's job, but the picker MUST ask for it
  // — without it the list offers accounts that can only answer 409.
  it('asks only for accounts that own no hotel', async () => {
    mockLists([], [account({ id: 'u2', name: 'New Owner', email: 'new@example.com' })]);
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Add hotel' }));
    await user.click(screen.getByLabelText('Owner'));

    await waitFor(() => {
      expect(usersRequestUrls.length).toBeGreaterThan(0);
    });
    expect(usersRequestUrls.every((url) => url.includes('filter%5Bunassigned%5D=true'))).toBe(true);
  });

  // The current owner owns this hotel, so `filter[unassigned]=true` never
  // answers with it. The form holds it from ?include=owner and merges it in.
  it('finds the current owner by typing their name, though the server excludes them', async () => {
    mockLists([hotel()], []);
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.type(screen.getByLabelText('Owner'), 'Owner One');

    // Asserted as an option, not as text: the owner's email is also in the
    // table's Owner column, so a bare text query passes without the picker.
    expect(await screen.findByRole('option', { name: /owner@example\.com/ })).toBeInTheDocument();
  });

  // The defect spec 0021 names: before it, the trigger fell back to the raw
  // uuid whenever the owner was absent from the one page the picker held. The
  // eligible set here is 60 other accounts, so the owner is on no page of it at
  // all — the email can only have come from `?include=owner`. A fixture that
  // put the owner in the eligible list too would pass either way.
  it('shows the current owner by email when they are on no page of the eligible list', async () => {
    const others = Array.from({ length: 60 }, (_, index) =>
      account({ id: `x${index}`, name: `Other ${index}`, email: `other${index}@example.com` }),
    );
    mockLists([hotel()], others);
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const owner = await screen.findByLabelText('Owner');

    await waitFor(() => {
      expect(owner).toHaveValue('owner@example.com');
    });
  });

  // Merged, not pinned: showing it for a term it does not match would be the
  // same lie in the other direction.
  it('does not offer the current owner for a term they do not match', async () => {
    mockLists([hotel()], []);
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.type(screen.getByLabelText('Owner'), 'zzz');

    expect(await screen.findByText('No rows match those filters.')).toBeInTheDocument();
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
  });

  it('states why the list is empty when no account is eligible', async () => {
    mockLists([], []);
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Add hotel' }));
    await user.click(screen.getByLabelText('Owner'));

    expect(
      await screen.findByText('No accounts without a hotel — create one first.'),
    ).toBeInTheDocument();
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
