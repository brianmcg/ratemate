import { asc, count, eq } from 'drizzle-orm';
import type { RoomBody, RoomListQuery, RoomUpdateBody } from './rooms.schema.js';
import type { Database } from '@api/db/index.js';
import { type Room, rooms } from '@api/db/schema/index.js';
import { httpError, isConstraintViolation } from '@api/utils/index.js';

// Matched by name, so another constraint on rooms is not reported as a
// duplicate number.
const NUMBER_CONSTRAINT = 'rooms_hotel_number_unique';
const HOTEL_CONSTRAINT = 'rooms_hotel_id_hotels_id_fk';

// A patch that only moves a room between hotels carries no number to name.
const duplicateMessage = (number: number | undefined) =>
  number === undefined
    ? 'That room number already exists in this hotel'
    : `Room number ${number} already exists in this hotel`;

// Translated here, not in the route, so a driver error code does not travel up
// to HTTP wiring. Unhandled it answers 500.
const asHttpError = async <T>(work: Promise<T>, number: number | undefined): Promise<T> => {
  try {
    return await work;
  } catch (error: unknown) {
    if (isConstraintViolation(error, 'uniqueViolation', NUMBER_CONSTRAINT)) {
      throw httpError(409, duplicateMessage(number));
    }

    // The hotel is checked by the foreign key, not by a prior select: a
    // read-then-write races a concurrent delete of the hotel.
    if (isConstraintViolation(error, 'foreignKeyViolation', HOTEL_CONSTRAINT)) {
      throw httpError(404, 'Hotel not found');
    }

    throw error;
  }
};

// The total lets a caller tell a short page from the last one, and counts the
// same filtered set the page came from.
export const findAllRooms = async (
  database: Database,
  { hotelId, limit, offset }: RoomListQuery,
): Promise<{ items: Room[]; total: number }> => {
  const where = hotelId === undefined ? undefined : eq(rooms.hotelId, hotelId);

  const [items, totals] = await Promise.all([
    database
      .select()
      .from(rooms)
      .where(where)
      .orderBy(asc(rooms.createdAt), asc(rooms.id))
      .limit(limit)
      .offset(offset),
    database.select({ value: count() }).from(rooms).where(where),
  ]);

  return { items, total: totals[0]?.value ?? 0 };
};

export const findRoomById = async (database: Database, id: string): Promise<Room | undefined> => {
  const [room] = await database.select().from(rooms).where(eq(rooms.id, id));

  return room;
};

export const createRoom = async (database: Database, body: RoomBody): Promise<Room> => {
  const [room] = await asHttpError(database.insert(rooms).values(body).returning(), body.number);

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
  const [room] = await asHttpError(
    database.update(rooms).set(body).where(eq(rooms.id, id)).returning(),
    body.number,
  );

  return room;
};

export const deleteRoom = async (database: Database, id: string): Promise<Room | undefined> => {
  const [room] = await database.delete(rooms).where(eq(rooms.id, id)).returning();

  return room;
};
