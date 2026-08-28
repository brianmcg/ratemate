import { asc, count, eq } from 'drizzle-orm';
import type { RoomBody, RoomListQuery, RoomUpdateBody } from './rooms.schema.js';
import type { Database } from '@api/db/index.js';
import { type Room, rooms } from '@api/db/schema/index.js';
import { httpError } from '@api/utils/index.js';

// Postgres' unique_violation. Matched together with the constraint name rather
// than on the code alone, so a second unique index added to rooms later cannot
// be reported as a duplicate number.
const UNIQUE_VIOLATION = '23505';
const NUMBER_CONSTRAINT = 'rooms_number_unique';

const isDuplicateNumber = (error: unknown) => {
  // Drizzle wraps a driver failure in DrizzleQueryError and hangs the
  // PostgresError -- which is what carries the code and the constraint -- off
  // `cause`. The error itself is checked too, so this holds either way.
  const candidates = error instanceof Error ? [error.cause, error] : [error];

  return candidates.some((candidate) => {
    const fields = candidate as Record<string, unknown> | undefined;

    return fields?.code === UNIQUE_VIOLATION && fields?.constraint_name === NUMBER_CONSTRAINT;
  });
};

// Translated here, at the statement that can raise it, rather than in the
// route: the alternative is letting a driver error code travel up so HTTP
// wiring can interpret it, which leaks further than this does. Left unhandled
// it reaches the error handler as an unrecognised failure and answers 500,
// which is wrong -- a duplicate number is something the caller sent.
const asConflict = async <T>(work: Promise<T>, number: number | undefined): Promise<T> => {
  try {
    return await work;
  } catch (error: unknown) {
    if (isDuplicateNumber(error)) {
      throw httpError(409, `Room number ${number} already exists`);
    }

    throw error;
  }
};

// Returns the page alongside the total, so a caller can tell whether more rows
// exist without fetching another page to find out. Both run concurrently: they
// are independent, and the count is the slower of the two.
export const findAllRooms = async (
  database: Database,
  { limit, offset }: RoomListQuery,
): Promise<{ items: Room[]; total: number }> => {
  const [items, totals] = await Promise.all([
    database
      .select()
      .from(rooms)
      .orderBy(asc(rooms.createdAt), asc(rooms.id))
      .limit(limit)
      .offset(offset),
    database.select({ value: count() }).from(rooms),
  ]);

  return { items, total: totals[0]?.value ?? 0 };
};

export const findRoomById = async (database: Database, id: string): Promise<Room | undefined> => {
  const [room] = await database.select().from(rooms).where(eq(rooms.id, id));

  return room;
};

export const createRoom = async (database: Database, body: RoomBody): Promise<Room> => {
  const [room] = await asConflict(database.insert(rooms).values(body).returning(), body.number);

  if (!room) {
    throw new Error('Failed to create room');
  }

  return room;
};

export const updateRoom = async (
  database: Database,
  id: string,
  body: RoomUpdateBody,
): Promise<Room | undefined> => {
  const [room] = await asConflict(
    database.update(rooms).set(body).where(eq(rooms.id, id)).returning(),
    body.number,
  );

  return room;
};

export const deleteRoom = async (database: Database, id: string): Promise<Room | undefined> => {
  const [room] = await database.delete(rooms).where(eq(rooms.id, id)).returning();

  return room;
};
