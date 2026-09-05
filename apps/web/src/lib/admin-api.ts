import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  API_VERSION,
  HOTEL_INCLUDES,
  type Account,
  type AccountCollectionDocument,
  type accountFilterQueryProperties,
  type AccountDocument,
  type HotelBody,
  type HotelCollectionDocument,
  type HotelDocument,
  type hotelFilterQueryProperties,
  type HotelWithOwner,
  type UserCreateBody,
  type UserUpdateBody,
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

const HOTELS_PATH = `/${API_VERSION}/hotels`;
const USERS_PATH = `/${API_VERSION}/users`;

const hotelsKey = ['admin', 'hotels'] as const;
const usersKey = ['admin', 'users'] as const;

// The bare name inside one of `apps/api`'s own `'filter[name]'`-shaped query
// keys. Deriving it from the schema's own property names, rather than typing
// `name`/`q`/`unassigned` by hand a second time, means a filter renamed on the
// server becomes a compile error here — not a `filter[...]` this app keeps
// sending after nobody reads it anymore.
type FilterKey<T extends string> = T extends `filter[${infer K}]` ? K : never;

// What the hotels table's name box resolves to. Undefined is an empty box.
export type HotelFilters = Partial<
  Record<FilterKey<keyof typeof hotelFilterQueryProperties>, string>
>;

// One search over every column the table shows, matched by the server against
// name, email and role alike. `unassigned` is not a search: it restricts the
// collection to accounts a hotel may still be assigned to — see spec 0021.
export type AccountFilters = {
  [K in FilterKey<keyof typeof accountFilterQueryProperties>]?: K extends 'unassigned'
    ? true
    : string;
};

// The query the first page is asked for. Every later page follows `links.next`,
// which carries these forward on its own.
const withFilters = (path: string, filters: Record<string, string | boolean | undefined>) => {
  const query = new URLSearchParams();

  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') {
      query.set(`filter[${key}]`, String(value));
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
// `pageParam` is the first page's path, then whatever `links.next` said — a
// whole path either way, so one call serves both. The two hooks below are
// deliberately spelled out rather than sharing a generic: the shared version
// needed a lint suppression to express, which is a worse thing to read than
// eight parallel lines.
export function useHotels(filters: HotelFilters = {}) {
  return useInfiniteQuery({
    queryKey: [...hotelsKey, filters] as const,
    queryFn: async ({ pageParam }) =>
      hotelPageFrom(await api.get<HotelCollectionDocument>(pageParam)),
    initialPageParam: withFilters(`${HOTELS_PATH}?include=${HOTEL_INCLUDES[0]}`, filters),
    getNextPageParam: (page: Page<HotelWithOwner>) => page.next,
  });
}

export function useUsers(filters: AccountFilters = {}) {
  return useInfiniteQuery({
    queryKey: [...usersKey, filters] as const,
    queryFn: async ({ pageParam }) =>
      accountPageFrom(await api.get<AccountCollectionDocument>(pageParam)),
    initialPageParam: withFilters(USERS_PATH, filters),
    getNextPageParam: (page: Page<Account>) => page.next,
  });
}

export function useCreateHotel(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (body: HotelBody) =>
      hotelFrom(await api.post<HotelDocument>(HOTELS_PATH, hotelCreateDocument(body), csrfToken)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: hotelsKey }),
  });
}

export function useUpdateHotel(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, body }: { id: string; body: HotelBody }) =>
      hotelFrom(
        await api.patch<HotelDocument>(
          `${HOTELS_PATH}/${id}`,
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
    mutationFn: (id: string) => api.delete(`${HOTELS_PATH}/${id}`, csrfToken),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: hotelsKey }),
  });
}

export function useCreateUser(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (body: UserCreateBody) =>
      accountFrom(await api.post<AccountDocument>(USERS_PATH, userCreateDocument(body), csrfToken)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: usersKey }),
  });
}

export function useUpdateUser(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, body }: { id: string; body: UserUpdateBody }) =>
      accountFrom(
        await api.patch<AccountDocument>(
          `${USERS_PATH}/${id}`,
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
    mutationFn: (id: string) => api.delete(`${USERS_PATH}/${id}`, csrfToken),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: usersKey });
      // Deleting an account cascades to any hotel it owned.
      void queryClient.invalidateQueries({ queryKey: hotelsKey });
    },
  });
}
