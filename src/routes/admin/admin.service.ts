import { asc, count, eq } from 'drizzle-orm';
import type { HotelBody } from './admin.schema.js';
import type { Database } from '@api/db/index.js';
import { type Hotel, hotels, users } from '@api/db/schema/index.js';
import { httpError, type PaginationQuery } from '@api/utils/index.js';

// Unscoped on purpose. These are the operator's routes, and they are the only
// queries in the application that carry no hotel filter. Kept in their own
// module so a change here cannot reach the tenant surface by accident.

export type AccountSummary = {
  id: string;
  email: string;
  role: string;
  // eslint-disable-next-line @typescript-eslint/no-restricted-types -- drizzle returns null for a nullable column
  hotelId: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export const findAllHotels = async (
  database: Database,
  { limit, offset }: PaginationQuery,
): Promise<{ items: Hotel[]; total: number }> => {
  const [items, totals] = await Promise.all([
    database
      .select()
      .from(hotels)
      .orderBy(asc(hotels.createdAt), asc(hotels.id))
      .limit(limit)
      .offset(offset),
    database.select({ value: count() }).from(hotels),
  ]);

  return { items, total: totals[0]?.value ?? 0 };
};

export const findHotel = async (database: Database, id: string): Promise<Hotel | undefined> => {
  const [hotel] = await database.select().from(hotels).where(eq(hotels.id, id));

  return hotel;
};

export const renameHotel = async (
  database: Database,
  id: string,
  body: HotelBody,
): Promise<Hotel | undefined> => {
  const [hotel] = await database.update(hotels).set(body).where(eq(hotels.id, id)).returning();

  return hotel;
};

// Cascades the rooms and nulls the owner's hotel_id. The account survives.
export const deleteHotel = async (database: Database, id: string): Promise<Hotel | undefined> => {
  const [hotel] = await database.delete(hotels).where(eq(hotels.id, id)).returning();

  return hotel;
};

// The nested room routes name a hotel in the path. Without this an unknown
// hotel would list as empty, which reads as "no rooms" rather than "no hotel".
export const requireHotelExists = async (database: Database, id: string): Promise<void> => {
  const hotel = await findHotel(database, id);

  if (!hotel) {
    throw httpError(404, 'Hotel not found');
  }
};

// Selected field by field, never `select()`. A column added to users later
// cannot reach this response by being forgotten -- the password hash least of
// all.
export const findAllUsers = async (
  database: Database,
  { limit, offset }: PaginationQuery,
): Promise<{ items: AccountSummary[]; total: number }> => {
  const [items, totals] = await Promise.all([
    database
      .select({
        id: users.id,
        email: users.email,
        role: users.role,
        hotelId: users.hotelId,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .orderBy(asc(users.createdAt), asc(users.id))
      .limit(limit)
      .offset(offset),
    database.select({ value: count() }).from(users),
  ]);

  return { items, total: totals[0]?.value ?? 0 };
};
