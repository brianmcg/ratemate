import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import UsersSection from '@/pages/AdminUsersPage/components/UsersSection';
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

function document(data: object | object[]) {
  return { data };
}

// A collection additionally carries its own links. `next: null` is one page.
function collection(data: object[], next: string | null = null) {
  return { data, links: { self: '/v1/users', next } };
}

// What a write sends: the primary data of the document the client built.
type SentDocument = { data: { type: string; id?: string; attributes: Record<string, unknown> } };

// No /hotels handler is registered anywhere in this file. tests/setup.ts runs
// MSW with onUnhandledRequest: 'error', so this page requesting hotels at all
// fails the suite on its own, rather than needing its own assertion for it.
// The filter boxes are the point of these tests, so every list request records
// what it was asked for.
let usersRequestUrls: string[] = [];

function mockLists(users: object[]) {
  usersRequestUrls = [];
  server.use(
    http.get(`${apiUrl}/users`, ({ request }) => {
      usersRequestUrls.push(request.url);

      return HttpResponse.json(collection(users));
    }),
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
  it('lists users with their role, and no Hotel column', async () => {
    mockLists([account()]);
    renderSection();

    expect(await screen.findByText('Owner One')).toBeInTheDocument();
    expect(await screen.findByText('owner@example.com')).toBeInTheDocument();
    expect(await screen.findByText('User')).toBeInTheDocument();
    expect(screen.queryByText('Hotel')).not.toBeInTheDocument();
  });

  it('creates a user with the selected role', async () => {
    mockLists([]);
    let sent: SentDocument | undefined;
    server.use(
      http.post(`${apiUrl}/users`, async ({ request }) => {
        sent = (await request.json()) as SentDocument;
        return HttpResponse.json(document(account({ id: 'u2', ...sent.data.attributes })), {
          status: 201,
        });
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
      expect(sent).toMatchObject({
        data: {
          type: 'users',
          attributes: {
            email: 'new@example.com',
            name: 'New Person',
            password: 'a good password',
            role: 'user',
          },
        },
      });
    });
    // The server assigns ids, so a create MUST NOT name one.
    expect(sent?.data).not.toHaveProperty('id');
  });

  it('edits a user without sending a password when left blank', async () => {
    mockLists([account()]);
    let sent: SentDocument | undefined;
    server.use(
      http.patch(`${apiUrl}/users/u1`, async ({ request }) => {
        sent = (await request.json()) as SentDocument;
        return HttpResponse.json(document(account(sent.data.attributes)));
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
      // An update names the account it addresses, as the specification requires.
      expect(sent).toMatchObject({
        data: { type: 'users', id: 'u1', attributes: { name: 'Renamed Owner' } },
      });
    });
    expect(sent?.data.attributes).not.toHaveProperty('password');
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

describe('filtering the users table', () => {
  // The box belongs under its heading, inside the same cell. Beside it, in a
  // `h-10 whitespace-nowrap` header, it sat on the heading's line and spilled
  // over the column to its right.
  it('puts each column name above its own filter box', async () => {
    mockLists([account()]);
    renderSection();

    const box = await screen.findByLabelText('Filter by Name');
    const cell = box.closest('th');

    expect(cell).not.toBeNull();
    expect(box).toHaveAttribute('placeholder', 'Search…');
    // The heading is in the same cell, and reading order puts it above the box.
    expect(cell?.textContent?.startsWith('Name')).toBe(true);
  });

  it('asks the server for the text typed into a column box', async () => {
    mockLists([account()]);
    const user = userEvent.setup();
    renderSection();

    await user.type(await screen.findByLabelText('Filter by Name'), 'Ada');

    await waitFor(() => {
      expect(usersRequestUrls.at(-1)).toContain('filter%5Bname%5D=Ada');
    });
  });

  // The table shows a translated label, so the box matches against those and
  // sends what they resolved to. Matching `admin` on the server would match a
  // token the reader never sees.
  it('resolves a typed role against its label, not its wire value', async () => {
    mockLists([account({ role: 'admin' })]);
    const user = userEvent.setup();
    renderSection();

    await user.type(await screen.findByLabelText('Filter by Role'), 'aD');

    await waitFor(() => {
      expect(usersRequestUrls.at(-1)).toContain('filter%5Brole%5D=admin');
    });
  });

  // Role is a closed set matched exhaustively, so text matching no label can
  // match no row — there is nothing to ask the server.
  it('asks for nothing when the typed role matches no label', async () => {
    mockLists([account()]);
    const user = userEvent.setup();
    renderSection();

    await screen.findByText('Owner One');
    const before = usersRequestUrls.length;
    await user.type(await screen.findByLabelText('Filter by Role'), 'zzz');

    expect(await screen.findByText('No rows match those filters.')).toBeInTheDocument();
    expect(usersRequestUrls.length).toBe(before);
  });

  // The boxes are the only way to clear a filter, so they outlive the rows.
  it('keeps the filter boxes when nothing matches', async () => {
    mockLists([account()]);
    const user = userEvent.setup();
    renderSection();

    await user.type(await screen.findByLabelText('Filter by Role'), 'zzz');

    expect(await screen.findByLabelText('Filter by Role')).toBeInTheDocument();
    expect(screen.getByLabelText('Filter by Name')).toBeInTheDocument();
  });
});
