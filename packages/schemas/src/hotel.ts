import { type Static, Type } from 'typebox';
import { type Account, accountSchema } from './account.js';
import type { List, ListOf } from './list.js';

// Everything a hotel read may expand. `owner` is the only one, so the schema
// says so and any other value is a 400 rather than a word quietly ignored.
export const HOTEL_INCLUDES = ['owner'] as const;

// What the two hotel reads accept. Strict: a hotel id belongs in the path,
// where it is authorized, so one here is a 400.
export const hotelQuerySchema = Type.Object(
  {
    include: Type.Optional(
      Type.Enum(HOTEL_INCLUDES, {
        description: 'Expand the named relation. Without it the response names the owner by id.',
      }),
    ),
  },
  { additionalProperties: false },
);

// The shape both a hotel's owner and the operator read — and, since the admin
// UI lists and edits hotels directly, the shape apps/web renders too. `ownerId`
// is the hotel's own column and is always here; `owner` is the joined account,
// whole rather than picked from, and present only under `?include=owner`.
export const hotelResponseSchema = Type.Object(
  {
    id: Type.String({ format: 'uuid' }),
    ownerId: Type.String({ format: 'uuid' }),
    owner: Type.Optional(accountSchema),
    name: Type.String(),
    createdAt: Type.String({ format: 'date-time' }),
    updatedAt: Type.String({ format: 'date-time' }),
  },
  { description: 'A hotel, in the one shape both its owner and the operator read.' },
);

export type Hotel = Static<typeof hotelResponseSchema>;

// What `?include=owner` answers with. A caller that asked for the owner has
// ruled out its absence, so it names this rather than re-checking for one.
export type HotelWithOwner = Hotel & { owner: Account };

// The two shapes `GET /v1/hotels` answers with, so a consumer names what it
// receives rather than the schema the API validates against. `HotelList` is the
// listing without the include, which nothing reads yet; the admin table asks for
// the owner, so it names `HotelWithOwnerList`.
export type HotelList = List<typeof hotelResponseSchema>;

export type HotelWithOwnerList = ListOf<HotelWithOwner>;

// What both the owner's and the operator's forms send. Carries no id: a hotel
// is addressed by the path. `ownerId` is read only for a caller with
// MANAGE_ANY_HOTEL — see apps/api's hotels.routes.ts.
export const hotelBodySchema = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 256, pattern: String.raw`\S` }),
    ownerId: Type.Optional(Type.String({ format: 'uuid' })),
  },
  { additionalProperties: false },
);

export type HotelBody = Static<typeof hotelBodySchema>;
