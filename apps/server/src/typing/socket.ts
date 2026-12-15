import { typingSchema } from "@chat/protocol";
import { roomChannel } from "../rooms/service.js";
import type { ChatSocket } from "../server.js";
import type { TypingTracker } from "./tracker.js";

export function registerTypingHandlers(socket: ChatSocket, typing: TypingTracker) {
  const user = socket.data.user;

  // Fire-and-forget: no ack, and invalid or unauthorised signals are simply dropped.
  socket.on("typing:set", (input: unknown) => {
    const parsed = typingSchema.safeParse(input);
    if (!parsed.success || !socket.rooms.has(roomChannel(parsed.data.roomId))) return;
    typing.set(socket.id, user, parsed.data.roomId, parsed.data.isTyping);
  });

  socket.on("disconnect", () => typing.clear(socket.id, user));
}
