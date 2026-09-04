import { and, desc, eq, ilike, sql, type SQL } from 'drizzle-orm';
import type { HotelBody, HotelInclude, HotelPatch, HotelSummary } from './hotels.schema.js';
import type { Database } from '@api/db/index.js';
import { type Hotel, hotels, users } from '@api/db/schema/index.js';
import {
  containsPattern,
  type Cursor,
  HotelAlreadyOwned,
  isConstraintViolation,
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

// A PATCH writes only the columns its document named: an absent member means
// "leave this alone", never "set it to nothing". Mirrors updateUser's own
// field-by-field build for the same reason.
const patchValues = (body: HotelPatch): { name?: string; ownerId?: string } => ({
  ...(body.name !== undefined && { name: body.name.trim() }),
  ...(body.ownerId !== undefined && { ownerId: body.ownerId }),
});

// The hotel's own columns, which every read selects. `ownerId` is one of them,
// so naming the owner never needs the join below.
const hotelColumns = {
  id: hotels.id,
  ownerId: hotels.ownerId,
  name: hotels.name,
  createdAt: hotels.createdAt,
  updatedAt: hotels.updatedAt,
};

// The one join behind every embedded owner, so the account a hotel reports is
// read the same way wherever it is read, and the one place `?include=` is read
// for its meaning. It runs only when the caller asked for it: the include
// governs the statement, not just what survives serialization. Inner, not left:
// `hotels.owner_id` is NOT NULL with an FK, so a hotel without an owner cannot
// exist and a left join would imply one that can.
const selectHotels = (database: Database, include: HotelInclude) =>
  include === 'owner'
    ? database
        .select({
          ...hotelColumns,
          owner: {
            id: users.id,
            email: users.email,
            name: users.name,
            role: users.role,
            createdAt: users.createdAt,
            updatedAt: users.updatedAt,
          },
        })
        .from(hotels)
        .innerJoin(users, eq(users.id, hotels.ownerId))
    : database.select(hotelColumns).from(hotels);

// A plain insert: `hotels.owner_id` is `NOT NULL UNIQUE`, so the database
// itself refuses a second hotel for the same owner or an owner naming nobody.
// `returning()` names only the id, so the row is read back here.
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

    const hotel = created && (await findHotelById(database, created.id, undefined));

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
  include: HotelInclude,
): Promise<HotelSummary | undefined> => {
  const [hotel] = await selectHotels(database, include).where(eq(hotels.id, id));

  return hotel;
};

export const findHotelByOwnerId = async (
  database: Database,
  ownerId: string,
): Promise<Hotel | undefined> => {
  const [hotel] = await database.select().from(hotels).where(eq(hotels.ownerId, ownerId));

  return hotel;
};

// Like the insert above, `returning()` names only the id, so the row — whose
// owner a reassignment may just have changed — is read back rather than assumed.
export const updateHotel = async (
  database: Database,
  hotelId: string,
  body: HotelPatch,
): Promise<HotelSummary | undefined> => {
  try {
    const [updated] = await database
      .update(hotels)
      .set(patchValues(body))
      .where(eq(hotels.id, hotelId))
      .returning({ id: hotels.id });

    return updated ? await findHotelById(database, updated.id, undefined) : undefined;
  } catch (error: unknown) {
    return translateOwnerConstraintViolation(error);
  }
};

// The FK runs from hotels to users, not the other way, so this touches no
// user row: the owner's account is untouched either way.
export const deleteOwnHotel = async (database: Database, hotelId: string): Promise<void> => {
  await database.delete(hotels).where(eq(hotels.id, hotelId));
};

// A row-value comparison, which Postgres satisfies from the composite index in
// one descent — not the OR-of-ANDs a hand-expanded version would be. Newest
// first, so the seek runs backwards through the same index.
const before = (cursor: Cursor): SQL =>
  sql`(${hotels.createdAt}, ${hotels.id}) < (${cursor.createdAt.toISOString()}::timestamptz, ${cursor.id}::uuid)`;

// Unscoped, and the only query here that is. Reachable only by the operator.
// `limit` is the page size plus one: the extra row is what says whether another
// page exists, at no cost of a second statement.
export type HotelFilters = { name?: string };

export const findAllHotels = async (
  database: Database,
  include: HotelInclude,
  page: { limit: number; after?: Cursor },
  filters: HotelFilters = {},
): Promise<HotelSummary[]> =>
  selectHotels(database, include)
    .where(
      and(
        filters.name === undefined ? undefined : ilike(hotels.name, containsPattern(filters.name)),
        page.after ? before(page.after) : undefined,
      ),
    )
    .orderBy(desc(hotels.createdAt), desc(hotels.id))
    .limit(page.limit);
