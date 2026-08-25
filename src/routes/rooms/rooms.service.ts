import { eq } from 'drizzle-orm';
import type { RoomBody, RoomUpdateBody } from './rooms.schema';
import type { Database } from '@api/db';
import { rooms } from '@api/db/schemas';

export const findAllRooms = (database: Database) => database.select().from(rooms);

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
