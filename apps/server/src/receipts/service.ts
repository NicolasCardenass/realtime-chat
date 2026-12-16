import type { ReadReceiptDto } from "@chat/protocol";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { Database } from "../database/client.js";
import { messages, roomMembers } from "../database/schema.js";
import { ChatError } from "../errors.js";

export class ReceiptService {
  constructor(private readonly db: Database) {}

  /**
   * Move the user's read receipt forward to `messageId`. Receipts never go
   * backwards: marking an older message (e.g. from another tab that lagged)
   * keeps the newer one. Returns the receipt and whether it changed.
   */
  async markRead(
    userId: string,
    roomId: string,
    messageId: string,
  ): Promise<{ receipt: ReadReceiptDto; changed: boolean }> {
    const [message] = await this.db
      .select({ seq: messages.seq })
      .from(messages)
      .where(and(eq(messages.id, messageId), eq(messages.roomId, roomId)));
    if (!message) throw new ChatError("Message not found in this room");

    // A single conditional UPDATE, so two tabs racing can't move the receipt backwards.
    const now = new Date();
    const [updated] = await this.db
      .update(roomMembers)
      .set({ lastReadMessageId: messageId, lastReadAt: now })
      .where(
        and(
          eq(roomMembers.roomId, roomId),
          eq(roomMembers.userId, userId),
          sql`coalesce((select seq from ${messages} where ${messages.id} = ${roomMembers.lastReadMessageId}), 0) < ${message.seq}`,
        ),
      )
      .returning({ lastReadAt: roomMembers.lastReadAt });

    if (updated) {
      return {
        receipt: { roomId, userId, messageId, readAt: now.toISOString() },
        changed: true,
      };
    }
    const current = (await this.forRoom(roomId)).find((receipt) => receipt.userId === userId);
    if (!current) throw new ChatError("Join the room before marking messages as read");
    return { receipt: current, changed: false };
  }

  /** Every member's read receipt in a room. */
  async forRoom(roomId: string): Promise<ReadReceiptDto[]> {
    const rows = await this.db
      .select({
        userId: roomMembers.userId,
        messageId: roomMembers.lastReadMessageId,
        readAt: roomMembers.lastReadAt,
      })
      .from(roomMembers)
      .where(and(eq(roomMembers.roomId, roomId), isNotNull(roomMembers.lastReadMessageId)));
    return rows.map((row) => ({
      roomId,
      userId: row.userId,
      messageId: row.messageId!,
      readAt: row.readAt!.toISOString(),
    }));
  }
}
