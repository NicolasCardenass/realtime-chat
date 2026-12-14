import type { HistoryPage, MessageDto } from "@chat/protocol";
import { and, desc, eq, lt } from "drizzle-orm";
import type { Database } from "../database/client.js";
import { messages, users } from "../database/schema.js";
import { ChatError, NotFoundError } from "../errors.js";
import type { RoomService } from "../rooms/service.js";

type NewMessage = { roomId: string; authorId: string; body: string; clientId: string };

export class MessageService {
  constructor(
    private readonly db: Database,
    private readonly rooms: RoomService,
  ) {}

  private select() {
    return this.db
      .select({
        id: messages.id,
        seq: messages.seq,
        roomId: messages.roomId,
        body: messages.body,
        clientId: messages.clientId,
        createdAt: messages.createdAt,
        authorId: users.id,
        authorName: users.name,
      })
      .from(messages)
      .innerJoin(users, eq(users.id, messages.authorId));
  }

  private toDto(row: Awaited<ReturnType<MessageService["select"]>>[number]): MessageDto {
    return {
      id: row.id,
      roomId: row.roomId,
      author: { id: row.authorId, name: row.authorName },
      body: row.body,
      clientId: row.clientId,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async assertMember(userId: string, roomId: string) {
    if (!(await this.rooms.isMember(userId, roomId))) {
      throw new ChatError("Join the room before reading or sending messages");
    }
  }

  /**
   * Store a message. If the same author already sent this clientId (a retry after
   * a reconnect), the stored message is returned with `created: false` instead.
   */
  async send(input: NewMessage): Promise<{ message: MessageDto; created: boolean }> {
    await this.assertMember(input.authorId, input.roomId);
    const [inserted] = await this.db
      .insert(messages)
      .values(input)
      .onConflictDoNothing({ target: [messages.authorId, messages.clientId] })
      .returning({ id: messages.id });

    const [row] = await this.select().where(
      inserted
        ? eq(messages.id, inserted.id)
        : and(eq(messages.authorId, input.authorId), eq(messages.clientId, input.clientId)),
    );
    if (!row) throw new NotFoundError("Message not found");
    if (row.roomId !== input.roomId)
      throw new ChatError("This message id was used in another room");
    return { message: this.toDto(row), created: inserted !== undefined };
  }

  /**
   * Messages older than `before` (newest page when omitted), returned oldest first.
   * The cursor is a message id; pages are cut by insertion sequence, so new messages
   * arriving meanwhile never shift or duplicate older pages.
   */
  async history(
    userId: string,
    query: { roomId: string; before?: string | undefined; limit: number },
  ): Promise<HistoryPage> {
    await this.assertMember(userId, query.roomId);

    const conditions = [eq(messages.roomId, query.roomId)];
    if (query.before) {
      const [cursor] = await this.db
        .select({ seq: messages.seq })
        .from(messages)
        .where(and(eq(messages.id, query.before), eq(messages.roomId, query.roomId)));
      if (!cursor) throw new ChatError("Invalid cursor");
      conditions.push(lt(messages.seq, cursor.seq));
    }

    // Fetch one extra row to know whether an older page exists.
    const rows = await this.select()
      .where(and(...conditions))
      .orderBy(desc(messages.seq))
      .limit(query.limit + 1);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit).reverse();
    return {
      messages: page.map((row) => this.toDto(row)),
      nextCursor: hasMore ? (page[0]?.id ?? null) : null,
    };
  }
}
