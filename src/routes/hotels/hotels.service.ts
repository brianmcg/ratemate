import { and, asc, count, eq, isNull } from 'drizzle-orm';
import type { HotelBody } from './hotels.schema.js';
import type { Database } from '@api/db/index.js';
import { type Hotel, hotels, users } from '@api/db/schema/index.js';
import {
  afterCursor,
  decodeCursor,
  HotelAlreadyOwned,
  type Page,
  type PaginationQuery,
  toPage,
} from '@api/utils/index.js';

// Normalising a value is not validating it, so it belongs here rather than in
// the schema. JSON Schema refuses a name with no non-whitespace character; it
// cannot rewrite one. Every write of `hotels.name` MUST pass through this.
const normalise = ({ name }: HotelBody): HotelBody => ({ name: name.trim() });

// One transaction, and the claim is an UPDATE guarded by `hotel_id IS NULL`
// rather than a prior SELECT. Two concurrent creates would both pass a
// check-then-write, and the loser's hotel would be left with no owner.
export const createOwnHotel = async (
  database: Database,
  userId: string,
  body: HotelBody,
): Promise<Hotel> =>
  database.transaction(async (tx) => {
    const [hotel] = await tx.insert(hotels).values(normalise(body)).returning();

    if (!hotel) {
      throw new Error('Failed to create hotel');
    }

    const claimed = await tx
      .update(users)
      .set({ hotelId: hotel.id })
      .where(and(eq(users.id, userId), isNull(users.hotelId)))
      .returning({ id: users.id });

    if (claimed.length === 0) {
      // Rolls back the insert too, so a refused create leaves nothing behind.
      throw new HotelAlreadyOwned();
    }

    return hotel;
  });

export const findHotelById = async (database: Database, id: string): Promise<Hotel | undefined> => {
  const [hotel] = await database.select().from(hotels).where(eq(hotels.id, id));

  return hotel;
};

export const renameOwnHotel = async (
  database: Database,
  hotelId: string,
  body: HotelBody,
): Promise<Hotel | undefined> => {
  const [hotel] = await database
    .update(hotels)
    .set(normalise(body))
    .where(eq(hotels.id, hotelId))
    .returning();

  return hotel;
};

// The rooms foreign key cascades and the users one sets null, so this one
// statement empties the hotel and returns its owner to zero.
export const deleteOwnHotel = async (database: Database, hotelId: string): Promise<void> => {
  await database.delete(hotels).where(eq(hotels.id, hotelId));
};

// Unscoped, and the only query here that is. Reachable only by the operator.
export const findAllHotels = async (
  database: Database,
  { limit, cursor, includeTotal }: PaginationQuery,
): Promise<Page<Hotel>> => {
  const seek = afterCursor(hotels.createdAt, hotels.id, decodeCursor('hotels', cursor));

  const rowsPromise = database
    .select()
    .from(hotels)
    .where(seek)
    .orderBy(asc(hotels.createdAt), asc(hotels.id))
    .limit(limit + 1);

  const totalPromise = includeTotal ? database.select({ value: count() }).from(hotels) : undefined;

  const [rows, totals] = await Promise.all([rowsPromise, totalPromise]);
  const page = toPage('hotels', rows, limit);

  return totals === undefined ? page : { ...page, total: totals[0]?.value ?? 0 };
};
