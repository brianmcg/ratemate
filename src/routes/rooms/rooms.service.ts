import { asc, eq } from 'drizzle-orm';
import type { RoomBody, RoomListQuery, RoomUpdateBody } from './rooms.schema';
import type { Database } from '@api/db';
import { rooms } from '@api/db/schema';

export const findAllRooms = (database: Database, { limit, offset }: RoomListQuery) =>
  database
    .select()
    .from(rooms)
    .orderBy(asc(rooms.createdAt), asc(rooms.id))
    .limit(limit)
    .offset(offset);

export const findRoomById = async (database: Database, id: string) => {
  const [room] = await database.select().from(rooms).where(eq(rooms.id, id));

  return room;
};

export const createRoom = async (database: Database, body: RoomBody) => {
  const [room] = await database.insert(rooms).values(body).returning();

  if (!room) {
    throw new Error('Failed to create room');
  }

  return room;
};

export const updateRoom = async (database: Database, id: string, body: RoomUpdateBody) => {
  const [room] = await database.update(rooms).set(body).where(eq(rooms.id, id)).returning();

  return room;
};

export const deleteRoom = async (database: Database, id: string) => {
  const [room] = await database.delete(rooms).where(eq(rooms.id, id)).returning();

  return room;
};
