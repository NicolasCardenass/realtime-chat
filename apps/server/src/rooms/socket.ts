import { joinRoomSchema } from "@chat/protocol";
import type { FastifyBaseLogger } from "fastify";
import type { ChatServer, ChatSocket } from "../server.js";
import { handler } from "../socket/handler.js";
import type { PresenceTracker } from "./presence.js";
import { roomChannel, type RoomService } from "./service.js";

export function registerRoomHandlers(
  io: ChatServer,
  socket: ChatSocket,
  rooms: RoomService,
  presence: PresenceTracker,
  log: FastifyBaseLogger,
) {
  const user = socket.data.user;

  socket.on(
    "room:join",
    handler(log, joinRoomSchema, async ({ roomId }) => {
      const room = await rooms.join(user.id, roomId);
      await socket.join(roomChannel(roomId));
      return { room, presence: await presence.joined(socket, roomId) };
    }),
  );

  socket.on(
    "room:leave",
    handler(log, joinRoomSchema, async ({ roomId }) => {
      await rooms.leave(user.id, roomId);
      // Leave on every tab of this user, not just this one.
      io.in(`user:${user.id}`).socketsLeave(roomChannel(roomId));
      await presence.left(user.id, roomId);
      return null;
    }),
  );
}
