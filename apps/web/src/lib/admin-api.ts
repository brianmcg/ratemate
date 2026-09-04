import {
  type QueryKey,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  AccountDocument,
  HotelBody,
  HotelDocument,
  UserCreateBody,
  UserUpdateBody,
} from 'schemas';
import { api } from '@/lib/api';
import {
  accountFrom,
  accountPageFrom,
  hotelCreateDocument,
  hotelFrom,
  hotelPageFrom,
  hotelUpdateDocument,
  type Page,
  userCreateDocument,
  userUpdateDocument,
} from '@/lib/jsonapi';

const hotelsKey = ['admin', 'hotels'] as const;
const usersKey = ['admin', 'users'] as const;

// What the hotels table's name box resolves to. Undefined is an empty box.
export type HotelFilters = { name?: string };

// One search over every column the table shows, matched by the server against
// name, email and role alike.
export type AccountFilters = { q?: string };

// The query the first page is asked for. Every later page follows `links.next`,
// which carries these forward on its own.
const withFilters = (path: string, filters: Record<string, string | undefined>) => {
  const query = new URLSearchParams();

  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') {
      query.set(`filter[${key}]`, value);
    }
  }

  const search = query.toString();

  return search === '' ? path : `${path}${path.includes('?') ? '&' : '?'}${search}`;
};

// Both collections page, so a screen reads them a page at a time and follows
// `links.next` rather than building the next query itself — see spec 0020. The
// hotels table renders the owner's name, so it asks for the owner: without the
// include a hotel response names one only by linkage.
// The filters are part of the key, so changing one starts a new query rather
// than appending to the pages already loaded under the old one.
// How this app reads a paged collection: the first page from a path it builds,
// and every page after it from the link the one before carried. `pageParam` is
// a whole path either way, so one call serves both.
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- `Document` is used in the body, which the rule does not count: it is what makes api.get return what `toPage` reads
function usePagedCollection<Document, Row>(
  queryKey: QueryKey,
  firstPage: string,
  toPage: (document: Document) => Page<Row>,
) {
  return useInfiniteQuery({
    queryKey,
    queryFn: async ({ pageParam }) => toPage(await api.get<Document>(pageParam)),
    initialPageParam: firstPage,
    getNextPageParam: (page: Page<Row>) => page.next,
  });
}

export function useHotels(filters: HotelFilters = {}) {
  return usePagedCollection(
    [...hotelsKey, filters],
    withFilters('/v1/hotels?include=owner', filters),
    hotelPageFrom,
  );
}

export function useUsers(filters: AccountFilters = {}) {
  return usePagedCollection(
    [...usersKey, filters],
    withFilters('/v1/users', filters),
    accountPageFrom,
  );
}

export function useCreateHotel(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (body: HotelBody) =>
      hotelFrom(await api.post<HotelDocument>('/v1/hotels', hotelCreateDocument(body), csrfToken)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: hotelsKey }),
  });
}

export function useUpdateHotel(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, body }: { id: string; body: HotelBody }) =>
      hotelFrom(
        await api.patch<HotelDocument>(
          `/v1/hotels/${id}`,
          hotelUpdateDocument(id, body),
          csrfToken,
        ),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: hotelsKey }),
  });
}

export function useDeleteHotel(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => api.delete(`/v1/hotels/${id}`, csrfToken),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: hotelsKey }),
  });
}

export function useCreateUser(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (body: UserCreateBody) =>
      accountFrom(
        await api.post<AccountDocument>('/v1/users', userCreateDocument(body), csrfToken),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: usersKey }),
  });
}

export function useUpdateUser(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, body }: { id: string; body: UserUpdateBody }) =>
      accountFrom(
        await api.patch<AccountDocument>(
          `/v1/users/${id}`,
          userUpdateDocument(id, body),
          csrfToken,
        ),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: usersKey });
      // A role or owner-relevant edit can change which hotel an account owns
      // in another admin's view; cheap to also refresh, so just do it.
      void queryClient.invalidateQueries({ queryKey: hotelsKey });
    },
  });
}

export function useDeleteUser(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => api.delete(`/v1/users/${id}`, csrfToken),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: usersKey });
      // Deleting an account cascades to any hotel it owned.
      void queryClient.invalidateQueries({ queryKey: hotelsKey });
    },
  });
}
