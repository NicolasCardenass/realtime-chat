import type { RoomDto } from "@chat/protocol";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Database } from "../database/client.js";
import { roomMembers, rooms } from "../database/schema.js";
import { NotFoundError } from "../errors.js";

/** Socket.IO room that receives a chat room's events. */
export const roomChannel = (roomId: string) => `room:${roomId}`;

export class RoomService {
  constructor(private readonly db: Database) {}

  private select(userId: string) {
    return this.db
      .select({
        id: rooms.id,
        name: rooms.name,
        createdAt: rooms.createdAt,
        memberCount: sql<number>`(select count(*)::int from ${roomMembers} where ${roomMembers.roomId} = ${rooms.id})`,
        joined: sql<boolean>`exists (select 1 from ${roomMembers} where ${roomMembers.roomId} = ${rooms.id} and ${roomMembers.userId} = ${userId})`,
        // Messages from others after the user's read receipt; 0 when not a member.
        unreadCount: sql<number>`coalesce((
          select count(*)::int
          from messages m
          join room_members rm on rm.room_id = m.room_id and rm.user_id = ${userId}
          left join messages last_read on last_read.id = rm.last_read_message_id
          where m.room_id = "rooms"."id"
            and m.author_id <> ${userId}
            and m.seq > coalesce(last_read.seq, 0)
        ), 0)`,
      })
      .from(rooms);
  }

  private toDto(row: { createdAt: Date } & Omit<RoomDto, "createdAt">): RoomDto {
    return { ...row, createdAt: row.createdAt.toISOString() };
  }

  async list(userId: string): Promise<RoomDto[]> {
    const rows = await this.select(userId).orderBy(
      asc(sql`lower(${rooms.name})`),
      asc(rooms.createdAt),
    );
    return rows.map((row) => this.toDto(row));
  }

  async get(userId: string, roomId: string): Promise<RoomDto> {
    const [row] = await this.select(userId).where(eq(rooms.id, roomId));
    if (!row) throw new NotFoundError("Room not found");
    return this.toDto(row);
  }

  /** Create a room; its creator becomes the first member. */
  async create(userId: string, name: string): Promise<RoomDto> {
    const id = await this.db.transaction(async (tx) => {
      const [room] = await tx
        .insert(rooms)
        .values({ name, createdBy: userId })
        .returning({ id: rooms.id });
      await tx.insert(roomMembers).values({ roomId: room!.id, userId });
      return room!.id;
    });
    return this.get(userId, id);
  }

  /** Join a room (idempotent). */
  async join(userId: string, roomId: string): Promise<RoomDto> {
    await this.get(userId, roomId);
    await this.db.insert(roomMembers).values({ roomId, userId }).onConflictDoNothing();
    return this.get(userId, roomId);
  }

  async leave(userId: string, roomId: string): Promise<void> {
    await this.db
      .delete(roomMembers)
      .where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, userId)));
  }

  async isMember(userId: string, roomId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ userId: roomMembers.userId })
      .from(roomMembers)
      .where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, userId)));
    return row !== undefined;
  }
}
