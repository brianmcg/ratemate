import { asc, count, eq } from 'drizzle-orm';
import type { HotelBody, HotelListQuery, HotelUpdateBody } from './hotels.schema.js';
import type { Database } from '@api/db/index.js';
import { type Hotel, hotels } from '@api/db/schema/index.js';
import { httpError, isConstraintViolation } from '@api/utils/index.js';

// The rooms foreign key is ON DELETE RESTRICT, so Postgres raises this rather
// than removing a hotel's rooms.
const ROOMS_HOTEL_CONSTRAINT = 'rooms_hotel_id_hotels_id_fk';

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

export const deleteHotel = async (database: Database, id: string): Promise<Hotel | undefined> => {
  try {
    const [hotel] = await database.delete(hotels).where(eq(hotels.id, id)).returning();

    return hotel;
  } catch (error: unknown) {
    if (isConstraintViolation(error, 'restrictViolation', ROOMS_HOTEL_CONSTRAINT)) {
      throw httpError(409, 'Hotel still has rooms');
    }

    throw error;
  }
};
