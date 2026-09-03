import type { FastifyRequest } from 'fastify';
import { Type } from 'typebox';
import { findHotelById } from '@api/routes/hotels/hotels.service.js';
import { HotelNotFound, MANAGE_ANY_HOTEL, NoHotel, resolveScope } from '@api/utils/index.js';

// `me` means the caller's own hotel: restating an id the server already holds is
// an opportunity to send the wrong one.
export const hotelScopeParametersSchema = Type.Object({
  hotelId: Type.Union([Type.Literal('me'), Type.String({ format: 'uuid' })], {
    description:
      'Either `me` for the hotel this caller owns, or a uuid. A hotel owned by another tenant answers 404, not 403.',
  }),
});

// Explicit allows and a terminal deny, so a role added later that forgets its
// branch is refused rather than admitted.
export const resolveHotelScope = async (request: FastifyRequest): Promise<string> => {
  const { hotelId } = request.params as { hotelId?: string };

  if (hotelId === undefined) {
    // A wiring mistake, not a client error.
    throw new Error('a hotel-scoped route MUST be mounted under a :hotelId prefix');
  }

  if (hotelId === 'me') {
    if (request.user.hotelId === null) {
      throw new NoHotel();
    }

    return request.user.hotelId;
  }

  const resource = await resolveScope(request, hotelId, {
    ownsById: (user, id) => user.hotelId === id,
    bypassPermission: MANAGE_ANY_HOTEL,
    // Existence and scope only, so it expands nothing. A read that wants an
    // owner fetches it itself.
    lookup: (database, id) => findHotelById(database, id, undefined),
    notFound: () => new HotelNotFound(),
  });

  if (resource) {
    request.resolvedHotel = resource;
  }

  return hotelId;
};
