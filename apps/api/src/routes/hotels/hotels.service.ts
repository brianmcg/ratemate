import { asc, count, eq } from 'drizzle-orm';
import type { HotelBody, HotelSummary } from './hotels.schema.js';
import type { Database } from '@api/db/index.js';
import { type Hotel, hotels, users } from '@api/db/schema/index.js';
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

// Shared by insert and update, both of which write owner_id and so can hit
// either constraint.
const translateOwnerConstraintViolation = (error: unknown): never => {
  if (isConstraintViolation(error, 'uniqueViolation', OWNER_UNIQUE_CONSTRAINT)) {
    throw new HotelAlreadyOwned();
  }

  if (isConstraintViolation(error, 'foreignKeyViolation', OWNER_FK_CONSTRAINT)) {
    throw new UserNotFound();
  }

  throw error;
};

// JSON Schema refuses an all-whitespace name but cannot rewrite one, so every
// write of `hotels.name` MUST pass through this.
const normalise = ({ name }: HotelBody): { name: string } => ({ name: name.trim() });

// The one join behind every hotel response, so the owner a hotel reports is
// read the same way wherever it is read. Inner, not left: `hotels.owner_id` is
// NOT NULL with an FK, so a hotel without an owner cannot exist and a left join
// would imply one that can. `id` and `createdAt` stay top-level, because the
// keyset cursor is built from them.
const selectHotelsWithOwner = (database: Database) =>
  database
    .select({
      id: hotels.id,
      name: hotels.name,
      createdAt: hotels.createdAt,
      updatedAt: hotels.updatedAt,
      owner: { id: users.id, name: users.name, email: users.email, role: users.role },
    })
    .from(hotels)
    .innerJoin(users, eq(users.id, hotels.ownerId));

// A plain insert: `hotels.owner_id` is `NOT NULL UNIQUE`, so the database
// itself refuses a second hotel for the same owner or an owner naming nobody.
// `returning()` cannot carry a join, so the owner is read back here.
export const createHotelForOwner = async (
  database: Database,
  ownerId: string,
  body: HotelBody,
): Promise<HotelSummary> => {
  try {
    const [created] = await database
      .insert(hotels)
      .values({ ...normalise(body), ownerId })
      .returning({ id: hotels.id });

    const hotel = created && (await findHotelById(database, created.id));

    if (!hotel) {
      throw new Error('Failed to create hotel');
    }

    return hotel;
  } catch (error: unknown) {
    return translateOwnerConstraintViolation(error);
  }
};

export const findHotelById = async (
  database: Database,
  id: string,
): Promise<HotelSummary | undefined> => {
  const [hotel] = await selectHotelsWithOwner(database).where(eq(hotels.id, id));

  return hotel;
};

export const findHotelByOwnerId = async (
  database: Database,
  ownerId: string,
): Promise<Hotel | undefined> => {
  const [hotel] = await database.select().from(hotels).where(eq(hotels.ownerId, ownerId));

  return hotel;
};

// Like the insert above, `returning()` carries no join, so the owner — which a
// reassignment may just have changed — is read back rather than assumed.
export const updateHotel = async (
  database: Database,
  hotelId: string,
  body: HotelBody,
): Promise<HotelSummary | undefined> => {
  try {
    const values =
      body.ownerId === undefined ? normalise(body) : { ...normalise(body), ownerId: body.ownerId };

    const [updated] = await database
      .update(hotels)
      .set(values)
      .where(eq(hotels.id, hotelId))
      .returning({ id: hotels.id });

    return updated ? await findHotelById(database, updated.id) : undefined;
  } catch (error: unknown) {
    return translateOwnerConstraintViolation(error);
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
): Promise<Page<HotelSummary>> => {
  const seek = afterCursor(hotels.createdAt, hotels.id, decodeCursor('hotels', cursor));

  const rowsQuery = selectHotelsWithOwner(database)
    .where(seek)
    .orderBy(asc(hotels.createdAt), asc(hotels.id))
    .limit(limit + 1);

  // Counted without the join: every hotel has exactly one owner, so joining
  // could only cost time, never change the number.
  const totalQuery = includeTotal ? database.select({ value: count() }).from(hotels) : undefined;

  return collectPage('hotels', rowsQuery, totalQuery, limit);
};
