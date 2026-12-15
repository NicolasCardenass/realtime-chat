import { historyQuerySchema, sendMessageSchema } from "@chat/protocol";
import type { FastifyBaseLogger } from "fastify";
import { roomChannel } from "../rooms/service.js";
import type { ChatSocket } from "../server.js";
import { handler } from "../socket/handler.js";
import type { TypingTracker } from "../typing/tracker.js";
import type { MessageService } from "./service.js";

export function registerMessageHandlers(
  socket: ChatSocket,
  messages: MessageService,
  typing: TypingTracker,
  log: FastifyBaseLogger,
) {
  const user = socket.data.user;

  socket.on(
    "message:send",
    handler(log, sendMessageSchema, async (input) => {
      const { message, created } = await messages.send({ ...input, authorId: user.id });
      // Sending ends "typing…" right away instead of waiting for it to expire.
      typing.clear(socket.id, user, input.roomId);
      // Everyone else in the room (including the sender's other tabs) gets the message;
      // the sender gets it in the ack. Retries aren't broadcast again.
      if (created) socket.to(roomChannel(input.roomId)).emit("message:new", message);
      return message;
    }),
  );

  socket.on(
    "message:history",
    handler(log, historyQuerySchema, (query) => messages.history(user.id, query)),
  );
}
