import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  Account,
  AccountList,
  Hotel,
  HotelBody,
  HotelWithOwnerList,
  UserCreateBody,
  UserUpdateBody,
} from 'schemas';
import { api } from '@/lib/api';

const hotelsKey = ['admin', 'hotels'] as const;
const usersKey = ['admin', 'users'] as const;

// Both collections answer whole, so a screen reading one never has to ask
// whether it is looking at all of it — see spec 0017. The hotels table renders
// the owner's name, so it asks for the owner: without the include a hotel
// response names one only by id.
export function useHotels() {
  return useQuery({
    queryKey: hotelsKey,
    queryFn: () => api.get<HotelWithOwnerList>('/hotels?include=owner'),
  });
}

export function useUsers() {
  return useQuery({
    queryKey: usersKey,
    queryFn: () => api.get<AccountList>('/users'),
  });
}

export function useCreateHotel(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: HotelBody) => api.post<Hotel>('/hotels', body, csrfToken),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: hotelsKey }),
  });
}

export function useUpdateHotel(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: HotelBody }) =>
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

export function useCreateUser(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: UserCreateBody) => api.post<Account>('/users', body, csrfToken),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: usersKey }),
  });
}

export function useUpdateUser(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UserUpdateBody }) =>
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
