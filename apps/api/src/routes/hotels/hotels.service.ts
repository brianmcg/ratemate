import { asc, count, eq } from 'drizzle-orm';
import type { HotelBody } from './hotels.schema.js';
import type { Database } from '@api/db/index.js';
import { type Hotel, hotels } from '@api/db/schema/index.js';
import {
  afterCursor,
  collectPage,
  decodeCursor,
  HotelAlreadyOwned,
  isConstraintViolation,
  type Page,
  type PaginationQuery,
  UserNotFound,
} from '@api/utils/index.js';

// A second hotel for the same owner is this constraint; an owner id naming
// nobody is this one. Matched by name, so a future constraint on the table
// is not reported as one of these two.
const OWNER_UNIQUE_CONSTRAINT = 'hotels_owner_id_unique';
const OWNER_FK_CONSTRAINT = 'hotels_owner_id_users_id_fk';

// JSON Schema refuses an all-whitespace name but cannot rewrite one, so every
// write of `hotels.name` MUST pass through this.
const normalise = ({ name }: HotelBody): { name: string } => ({ name: name.trim() });

// A plain insert: `hotels.owner_id` is `NOT NULL UNIQUE`, so the database
// itself refuses a second hotel for the same owner or an owner naming nobody.
export const createHotelForOwner = async (
  database: Database,
  ownerId: string,
  body: HotelBody,
): Promise<Hotel> => {
  try {
    const [hotel] = await database
      .insert(hotels)
      .values({ ...normalise(body), ownerId })
      .returning();

    if (!hotel) {
      throw new Error('Failed to create hotel');
    }

    return hotel;
  } catch (error: unknown) {
    if (isConstraintViolation(error, 'uniqueViolation', OWNER_UNIQUE_CONSTRAINT)) {
      throw new HotelAlreadyOwned();
    }

    if (isConstraintViolation(error, 'foreignKeyViolation', OWNER_FK_CONSTRAINT)) {
      throw new UserNotFound();
    }

    throw error;
  }
};

export const findHotelById = async (database: Database, id: string): Promise<Hotel | undefined> => {
  const [hotel] = await database.select().from(hotels).where(eq(hotels.id, id));

  return hotel;
};

export const findHotelByOwnerId = async (
  database: Database,
  ownerId: string,
): Promise<Hotel | undefined> => {
  const [hotel] = await database.select().from(hotels).where(eq(hotels.ownerId, ownerId));

  return hotel;
};

export const updateHotel = async (
  database: Database,
  hotelId: string,
  body: HotelBody,
): Promise<Hotel | undefined> => {
  try {
    const values =
      body.ownerId === undefined ? normalise(body) : { ...normalise(body), ownerId: body.ownerId };

    const [hotel] = await database
      .update(hotels)
      .set(values)
      .where(eq(hotels.id, hotelId))
      .returning();

    return hotel;
  } catch (error: unknown) {
    if (isConstraintViolation(error, 'uniqueViolation', OWNER_UNIQUE_CONSTRAINT)) {
      throw new HotelAlreadyOwned();
    }

    if (isConstraintViolation(error, 'foreignKeyViolation', OWNER_FK_CONSTRAINT)) {
      throw new UserNotFound();
    }

    throw error;
  }
};

// The FK runs from hotels to users, not the other way, so this touches no
// user row: the owner's account is untouched either way.
export const deleteOwnHotel = async (database: Database, hotelId: string): Promise<void> => {
  await database.delete(hotels).where(eq(hotels.id, hotelId));
};

// Unscoped, and the only query here that is. Reachable only by the operator.
export const findAllHotels = async (
  database: Database,
  { limit, cursor, includeTotal }: PaginationQuery,
): Promise<Page<Hotel>> => {
  const seek = afterCursor(hotels.createdAt, hotels.id, decodeCursor('hotels', cursor));

  const rowsQuery = database
    .select()
    .from(hotels)
    .where(seek)
    .orderBy(asc(hotels.createdAt), asc(hotels.id))
    .limit(limit + 1);

  const totalQuery = includeTotal ? database.select({ value: count() }).from(hotels) : undefined;

  return collectPage('hotels', rowsQuery, totalQuery, limit);
};
