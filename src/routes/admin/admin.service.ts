import { asc, count, eq } from 'drizzle-orm';
import type { HotelBody, HotelListQuery } from './admin.schema.js';
import type { Database } from '@api/db/index.js';
import { type Hotel, hotels } from '@api/db/schema/index.js';

// Unscoped on purpose. These are the operator's routes, and they are the only
// queries in the application that carry no hotel filter. Kept in their own
// module so a change here cannot reach the tenant surface by accident.

export const findAllHotels = async (
  database: Database,
  { limit, offset }: HotelListQuery,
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
