import { markReadSchema } from "@chat/protocol";
import type { FastifyBaseLogger } from "fastify";
import { roomChannel } from "../rooms/service.js";
import type { ChatServer, ChatSocket } from "../server.js";
import { handler } from "../socket/handler.js";
import type { ReceiptService } from "./service.js";

export function registerReceiptHandlers(
  io: ChatServer,
  socket: ChatSocket,
  receipts: ReceiptService,
  log: FastifyBaseLogger,
) {
  socket.on(
    "read:mark",
    handler(log, markReadSchema, async ({ roomId, messageId }) => {
      const { receipt, changed } = await receipts.markRead(socket.data.user.id, roomId, messageId);
      // The whole room hears about it, including the reader's other tabs (to clear unread badges).
      if (changed) io.to(roomChannel(roomId)).emit("read:update", receipt);
      return receipt;
    }),
  );
}
