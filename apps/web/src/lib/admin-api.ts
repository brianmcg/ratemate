import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Account, Hotel, Role } from 'schemas';
import { api } from '@/lib/api';

export type Page<T> = {
  items: T[];
  // oxlint-disable-next-line typescript/no-restricted-types -- the wire carries JSON null on the last page
  nextCursor: string | null;
  hasMore: boolean;
  total?: number;
};

const hotelsKey = ['admin', 'hotels'] as const;
const usersKey = ['admin', 'users'] as const;

// A full pager is explicitly out of scope for this admin console
// (0013-admin-foundation) — this asks for the API's largest page instead of
// building one.
const LIST_QUERY = '?limit=100&includeTotal=true';

export function useHotels() {
  return useQuery({
    queryKey: hotelsKey,
    queryFn: () => api.get<Page<Hotel>>(`/hotels${LIST_QUERY}`),
  });
}

export function useUsers() {
  return useQuery({
    queryKey: usersKey,
    queryFn: () => api.get<Page<Account>>(`/users${LIST_QUERY}`),
  });
}

export type HotelInput = { name: string; ownerId?: string };

export function useCreateHotel(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: HotelInput) => api.post<Hotel>('/hotels', body, csrfToken),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: hotelsKey }),
  });
}

export function useUpdateHotel(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: HotelInput }) =>
      api.patch<Hotel>(`/hotels/${id}`, body, csrfToken),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: hotelsKey }),
  });
}

export function useDeleteHotel(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => api.delete(`/hotels/${id}`, csrfToken),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: hotelsKey }),
  });
}

export type UserCreateInput = { email: string; name: string; password: string; role: Role };
export type UserUpdateInput = Partial<UserCreateInput>;

export function useCreateUser(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: UserCreateInput) => api.post<Account>('/users', body, csrfToken),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: usersKey }),
  });
}

export function useUpdateUser(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UserUpdateInput }) =>
      api.patch<Account>(`/users/${id}`, body, csrfToken),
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
    mutationFn: (id: string) => api.delete(`/users/${id}`, csrfToken),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: usersKey });
      // Deleting an account cascades to any hotel it owned.
      void queryClient.invalidateQueries({ queryKey: hotelsKey });
    },
  });
}
