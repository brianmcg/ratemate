import { eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { Type } from 'typebox';
import type { Database } from '@api/db/index.js';
import { type Hotel, hotels } from '@api/db/schema/index.js';
import { HotelNotFound, NoHotel } from '@api/utils/index.js';

// `me` means the caller's own, which the server already knows. Asking a client
// to restate its own id invites it sending the wrong one.
export const hotelScopeParametersSchema = Type.Object({
  hotelId: Type.Union([Type.Literal('me'), Type.String({ format: 'uuid' })], {
    description:
      'Either `me` for the hotel this caller owns, or a uuid. A hotel owned by another tenant answers 404, not 403.',
  }),
});

const findHotel = async (database: Database, id: string): Promise<Hotel | undefined> => {
  const [hotel] = await database.select().from(hotels).where(eq(hotels.id, id));

  return hotel;
};

// The single place that decides which hotel a request may touch.
//
// Explicit allows and a terminal deny. A role added later that forgets to add
// its branch is refused rather than admitted, which is the direction a mistake
// here MUST fail in.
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

  if (request.user.role === 'admin') {
    // Fetched, not merely counted, so an unknown hotel answers 404 rather than
    // scoping to nothing -- which would read as "no rooms" instead of "no
    // hotel". The row is handed on rather than discarded, so a handler that
    // needs it does not read the same row twice.
    const hotel = await findHotel(request.db, hotelId);

    if (!hotel) {
      throw new HotelNotFound();
    }

    request.resolvedHotel = hotel;

    return hotelId;
  }

  if (request.user.hotelId === hotelId) {
    return hotelId;
  }

  // Existence is not disclosed, so this is 404 rather than 403.
  throw new HotelNotFound();
};
