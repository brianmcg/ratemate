# Spec: Hotel Setup on the Dashboard

**Status:** draft, awaiting review

## Objective

Today `/dashboard` (`DashboardPage.tsx`) renders a generic `RoleLandingPage` placeholder for every `user`-role account, regardless of whether they own a hotel yet. This spec replaces that with the real first-login and returning-login experience for the hotel-manager end user:

- **No hotel yet** (`session.hotelId === null`): show a single-field "name your hotel" form. Submitting it creates the hotel and the user is immediately shown the placeholder home page below — no separate confirmation step.
- **Already has a hotel** (`session.hotelId !== null`): skip the form entirely. Show a placeholder home page titled with the hotel's name, body text "Under construction."

Nothing beyond `Users` + `Hotels` exists in the product yet, so this is the honest placeholder for that gap — not a fake dashboard. Confirmed intent (via `interview-me`, this conversation):

- User: the hotel-manager end user (`role: "user"`), one per hotel, non-technical.
- Constraint: a hotel is exactly `{ name }` — matches the current `hotels` schema (`apps/api/src/db/schema/hotels.ts`), no address/rooms/etc.
- The existing `Header` component already supplies logout/nav — untouched by this work.
- Out of scope: real dashboard content, the admin login experience (`/admin`), the login/register forms themselves.

No API changes. `POST /v1/hotels` (self-serve create, no `ownerId`) and `GET /v1/hotels/me` already do exactly what this needs (`apps/api/src/routes/hotels/hotels.routes.ts`). `session.hotelId` is already on the `Session` type (`packages/schemas/src/session.ts`), so the "does a hotel exist yet" check costs no extra request.

## Tech Stack

`apps/web` only: React 19, TanStack Query, react-hook-form + zod, shadcn/ui (`base-nova`), i18next. No new dependencies.

## Commands

Run from `apps/web/`:

```
pnpm run dev            # Vite dev server
pnpm run test           # Vitest unit/component tests
pnpm run test:watch
pnpm run lint
pnpm run typecheck      # via `tsc -b`, part of `pnpm run build`
pnpm run format:check
```

## Project Structure

New/changed files, following the existing layout:

```
apps/web/src/pages/DashboardPage.tsx        → becomes stateful (was static)
apps/web/src/components/CreateHotelForm.tsx → new: the one-field form
apps/web/src/components/RoleLandingPage.tsx → gains an optional body/description prop
apps/web/src/lib/hotel-api.ts               → new: useMyHotel(), useCreateMyHotel()
apps/web/src/i18n/locales/en.json           → new dashboard.setup.* / dashboard.placeholder.* keys

apps/web/tests/pages/DashboardPage.test.tsx        → new
apps/web/tests/components/CreateHotelForm.test.tsx → new
apps/web/tests/msw/handlers.ts                      → extend with GET/POST /hotels(/me) handlers
```

## Code Style

Follow `apps/web/CLAUDE.md` exactly: server state in TanStack Query (`useQuery`/`useMutation`), never `useState`+`useEffect` for it; request/response types from `schemas`; `AuthFormField` + zod resolver for the form, matching `HotelFormDialog.tsx`'s existing pattern minus the `ownerId` field it doesn't need. Example of the target shape for `hotel-api.ts`, mirroring `admin-api.ts`'s existing `useCreateHotel`:

```ts
export function useMyHotel(enabled: boolean) {
  return useQuery({
    queryKey: ['hotel', 'me'],
    queryFn: () => api.get<Hotel>('/hotels/me'),
    enabled,
  });
}

export function useCreateMyHotel(csrfToken: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string }) => api.post<Hotel>('/hotels', body, csrfToken),
    onSuccess: (hotel) =>
      queryClient.setQueryData(['session'], (old: Session | null | undefined) =>
        old ? { ...old, hotelId: hotel.id } : old,
      ),
  });
}
```

Merging the new `hotelId` straight into the cached `['session']` entry on success is deliberate: `session`'s `staleTime: Infinity` (see `auth-context.tsx`) means nothing else will refetch it, and a manual `invalidateQueries` would race a network round-trip the mutation's own response already answered.

## Testing Strategy

Vitest + React Testing Library, mirroring `src/` under `tests/`, MSW for the two hotel endpoints (`apps/web/CLAUDE.md`'s existing convention). Cover, at the component level:

- `session.hotelId === null` → the create-hotel form renders, not the placeholder.
- Submitting the form with a valid name → `POST /v1/hotels` fires with `{ name }`, and on success the placeholder appears with that name as the title, with no page navigation/reload.
- Submitting an empty name → client-side validation blocks the request (no network call).
- `session.hotelId !== null` → the form never renders; `GET /v1/hotels/me` fires and the placeholder shows once it resolves, titled with the returned hotel's name.
- A failed create (e.g. the server's `ERR_HOTEL_ALREADY_OWNED`, reachable if two tabs race) surfaces an inline error and leaves the form intact rather than crashing.

## Boundaries

- **Always:** run `pnpm run test`, `pnpm run typecheck`, `pnpm run lint` before considering a task done; reuse `AuthFormField`/`Translate`/shadcn primitives rather than hand-rolling; keep every user-facing string in `en.json`, none hardcoded.
- **Ask first:** any change to `apps/api` (none is expected — flag it here if implementation turns up a gap); any change to `RequireRole`/`AppRoutes.tsx` routing beyond what `DashboardPage.tsx` itself needs; renaming or restructuring `RoleLandingPage.tsx` in a way that affects `AdminPage.tsx`.
- **Never:** touch the admin dashboard/login flow; touch the `Header`/logout flow; add fields to the hotel-creation form beyond `name`; add a confirmation step between hotel creation and the placeholder.

## Success Criteria

- A `user`-role account with `hotelId === null` who logs in sees the one-field form, and nothing else, at `/dashboard`.
- Submitting a valid name creates the hotel and transitions to the placeholder (title = hotel name, body = "Under construction") without a full page reload or a second login.
- A `user`-role account with `hotelId !== null` who logs in goes straight to the placeholder; the form is never rendered or flashed.
- `AdminPage.tsx`'s placeholder is visually and behaviorally unchanged.
- `pnpm --filter web run test`, `typecheck`, and `lint` all pass.

## Open Questions

None outstanding — confirmed via the `interview-me` session preceding this spec.
