import { and, asc, count, eq } from 'drizzle-orm';
import type { RoomBody, RoomListQuery, RoomUpdateBody } from './rooms.schema.js';
import type { Database } from '@api/db/index.js';
import { type Room, rooms } from '@api/db/schema/index.js';
import { isConstraintViolation, RoomNumberTaken } from '@api/utils/index.js';

// Matched by name, so another constraint on rooms is not reported as a
// duplicate number.
const NUMBER_CONSTRAINT = 'rooms_hotel_number_unique';

// Translated here, not in the route, so a driver error code does not travel up
// to HTTP wiring. Unhandled it answers 500.
//
// A patch may omit the number, in which case this constraint cannot fire: the
// index is on (hotel_id, number), and a room cannot move between hotels. If it
// somehow does, that is an impossible state and MUST surface as a 500 rather
// than as a conflict message naming a number nobody sent.
const asConflict = async <T>(work: Promise<T>, number: number | undefined): Promise<T> => {
  try {
    return await work;
  } catch (error: unknown) {
    const isDuplicate = isConstraintViolation(error, 'uniqueViolation', NUMBER_CONSTRAINT);

    if (number !== undefined && isDuplicate) {
      throw new RoomNumberTaken(number);
    }

    throw error;
  }
};

// Every one of these takes hotelId as its first scoping argument, and every
// statement carries it in the WHERE clause. Scope is never a check applied
// after a row has been fetched: a missed check would then read another hotel's
// data, where a missing clause simply returns nothing.

export const findAllRooms = async (
  database: Database,
  hotelId: string,
  { limit, offset }: RoomListQuery,
): Promise<{ items: Room[]; total: number }> => {
  const scope = eq(rooms.hotelId, hotelId);

  const [items, totals] = await Promise.all([
    database
      .select()
      .from(rooms)
      .where(scope)
      .orderBy(asc(rooms.createdAt), asc(rooms.id))
      .limit(limit)
      .offset(offset),
    // The total is scoped too. An unscoped count would report how many rooms
    // every other hotel has.
    database.select({ value: count() }).from(rooms).where(scope),
  ]);

  return { items, total: totals[0]?.value ?? 0 };
};

export const findRoomById = async (
  database: Database,
  hotelId: string,
  id: string,
): Promise<Room | undefined> => {
  const [room] = await database
    .select()
    .from(rooms)
    .where(and(eq(rooms.id, id), eq(rooms.hotelId, hotelId)));

  return room;
};

export const createRoom = async (
  database: Database,
  hotelId: string,
  body: RoomBody,
): Promise<Room> => {
  const [room] = await asConflict(
    database
      .insert(rooms)
      .values({ ...body, hotelId })
      .returning(),
    body.number,
  );

  if (!room) {
    throw new Error('Failed to create room');
  }

  return room;
};

export const updateRoom = async (
  database: Database,
  hotelId: string,
  id: string,
  body: RoomUpdateBody,
): Promise<Room | undefined> => {
  const scoped = and(eq(rooms.id, id), eq(rooms.hotelId, hotelId));

  const [room] = await asConflict(
    database.update(rooms).set(body).where(scoped).returning(),
    body.number,
  );

  return room;
};

export const deleteRoom = async (
  database: Database,
  hotelId: string,
  id: string,
): Promise<Room | undefined> => {
  const [room] = await database
    .delete(rooms)
    .where(and(eq(rooms.id, id), eq(rooms.hotelId, hotelId)))
    .returning();

  return room;
};
