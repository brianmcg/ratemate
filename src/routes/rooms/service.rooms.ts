import { eq } from 'drizzle-orm';
import type { RoomBody, RoomUpdateBody } from './schema.rooms';
import type { db } from '@api/db';
import { rooms } from '@api/db/schemas';

export const findAllRooms = (database: typeof db) => database.select().from(rooms);

export const findRoomById = async (database: typeof db, id: string) => {
  const [room] = await database.select().from(rooms).where(eq(rooms.id, id));

  return room;
};

export const createRoom = async (database: typeof db, body: RoomBody) => {
  const [room] = await database.insert(rooms).values(body).returning();

  if (!room) {
    throw new Error('Failed to create room');
  }

  return room;
};

export const updateRoom = async (database: typeof db, id: string, body: RoomUpdateBody) => {
  const [room] = await database.update(rooms).set(body).where(eq(rooms.id, id)).returning();

  return room;
};

export const deleteRoom = async (database: typeof db, id: string) => {
  const [room] = await database.delete(rooms).where(eq(rooms.id, id)).returning();

  return room;
};
