import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AccountCollectionDocument,
  AccountDocument,
  HotelBody,
  HotelCollectionDocument,
  HotelDocument,
  UserCreateBody,
  UserUpdateBody,
} from 'schemas';
import { api } from '@/lib/api';
import {
  accountFrom,
  accountsFrom,
  hotelCreateDocument,
  hotelFrom,
  hotelsWithOwnerFrom,
  hotelUpdateDocument,
  userCreateDocument,
  userUpdateDocument,
} from '@/lib/jsonapi';

const hotelsKey = ['admin', 'hotels'] as const;
const usersKey = ['admin', 'users'] as const;

// Both collections answer whole, so a screen reading one never has to ask
// whether it is looking at all of it — see spec 0017. The hotels table renders
// the owner's name, so it asks for the owner: without the include a hotel
// response names one only by id.
export function useHotels() {
  return useQuery({
    queryKey: hotelsKey,
    queryFn: async () =>
      hotelsWithOwnerFrom(await api.get<HotelCollectionDocument>('/hotels?include=owner')),
  });
}

export function useUsers() {
  return useQuery({
    queryKey: usersKey,
    queryFn: async () => accountsFrom(await api.get<AccountCollectionDocument>('/users')),
  });
}

export function useCreateHotel(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (body: HotelBody) =>
      hotelFrom(await api.post<HotelDocument>('/hotels', hotelCreateDocument(body), csrfToken)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: hotelsKey }),
  });
}

export function useUpdateHotel(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, body }: { id: string; body: HotelBody }) =>
      hotelFrom(
        await api.patch<HotelDocument>(`/hotels/${id}`, hotelUpdateDocument(id, body), csrfToken),
      ),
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
    mutationFn: async (body: UserCreateBody) =>
      accountFrom(await api.post<AccountDocument>('/users', userCreateDocument(body), csrfToken)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: usersKey }),
  });
}

export function useUpdateUser(csrfToken: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, body }: { id: string; body: UserUpdateBody }) =>
      accountFrom(
        await api.patch<AccountDocument>(`/users/${id}`, userUpdateDocument(id, body), csrfToken),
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
    mutationFn: (id: string) => api.delete(`/users/${id}`, csrfToken),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: usersKey });
      // Deleting an account cascades to any hotel it owned.
      void queryClient.invalidateQueries({ queryKey: hotelsKey });
    },
  });
}
