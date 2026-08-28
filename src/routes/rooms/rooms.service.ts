import { asc, count, eq } from 'drizzle-orm';
import type { RoomBody, RoomListQuery, RoomUpdateBody } from './rooms.schema.js';
import type { Database } from '@api/db/index.js';
import { type Room, rooms } from '@api/db/schema/index.js';
import { httpError } from '@api/utils/index.js';

// Matched with the constraint name, so a second unique index on rooms is not
// reported as a duplicate number.
const UNIQUE_VIOLATION = '23505';
const NUMBER_CONSTRAINT = 'rooms_number_unique';

const isDuplicateNumber = (error: unknown) => {
  // Drizzle wraps the PostgresError, which carries the code, under `cause`.
  const candidates = error instanceof Error ? [error.cause, error] : [error];

  return candidates.some((candidate) => {
    const fields = candidate as Record<string, unknown> | undefined;

    return fields?.code === UNIQUE_VIOLATION && fields?.constraint_name === NUMBER_CONSTRAINT;
  });
};

// Translated here, not in the route, so a driver error code does not travel up
// to HTTP wiring. Unhandled it answers 500.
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

// The total lets a caller tell a short page from the last one.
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
