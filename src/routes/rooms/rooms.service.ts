import { asc, eq } from 'drizzle-orm';
import type { RoomBody, RoomListQuery, RoomUpdateBody } from './rooms.schema';
import type { Database } from '@api/db';
import { type Room, rooms } from '@api/db/schema';

export const findAllRooms = async (
  database: Database,
  { limit, offset }: RoomListQuery,
): Promise<Room[]> =>
  database
    .select()
    .from(rooms)
    .orderBy(asc(rooms.createdAt), asc(rooms.id))
    .limit(limit)
    .offset(offset);

export const findRoomById = async (database: Database, id: string): Promise<Room | undefined> => {
  const [room] = await database.select().from(rooms).where(eq(rooms.id, id));

  return room;
};

export const createRoom = async (database: Database, body: RoomBody): Promise<Room> => {
  const [room] = await database.insert(rooms).values(body).returning();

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
  const [room] = await database.update(rooms).set(body).where(eq(rooms.id, id)).returning();

  return room;
};

export const deleteRoom = async (database: Database, id: string): Promise<Room | undefined> => {
  const [room] = await database.delete(rooms).where(eq(rooms.id, id)).returning();

  return room;
};
