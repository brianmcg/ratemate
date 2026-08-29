import { asc, count, eq } from 'drizzle-orm';
import type { HotelBody, HotelListQuery, HotelUpdateBody } from './hotels.schema.js';
import type { Database } from '@api/db/index.js';
import { type Hotel, hotels } from '@api/db/schema/index.js';

// The total lets a caller tell a short page from the last one.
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

export const findHotelById = async (database: Database, id: string): Promise<Hotel | undefined> => {
  const [hotel] = await database.select().from(hotels).where(eq(hotels.id, id));

  return hotel;
};

export const createHotel = async (database: Database, body: HotelBody): Promise<Hotel> => {
  const [hotel] = await database.insert(hotels).values(body).returning();

  if (!hotel) {
    throw new Error('Failed to create hotel');
  }

  return hotel;
};

export const updateHotel = async (
  database: Database,
  id: string,
  body: HotelUpdateBody,
): Promise<Hotel | undefined> => {
  const [hotel] = await database.update(hotels).set(body).where(eq(hotels.id, id)).returning();

  return hotel;
};

// The rooms foreign key cascades, so this takes the hotel's rooms with it.
export const deleteHotel = async (database: Database, id: string): Promise<Hotel | undefined> => {
  const [hotel] = await database.delete(hotels).where(eq(hotels.id, id)).returning();

  return hotel;
};
