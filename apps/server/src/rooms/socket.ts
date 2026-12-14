import { joinRoomSchema, type PresenceDto, type UserDto } from "@chat/protocol";
import type { FastifyBaseLogger } from "fastify";
import type { ChatServer, ChatSocket } from "../server.js";
import { handler } from "../socket/handler.js";
import { roomChannel, type RoomService } from "./service.js";

/** Users with at least one socket in the room, across all server instances. */
export async function onlineUsers(io: ChatServer, roomId: string): Promise<PresenceDto> {
  const sockets = await io.in(roomChannel(roomId)).fetchSockets();
  const users = new Map<string, UserDto>();
  for (const socket of sockets) users.set(socket.data.user.id, socket.data.user);
  return { roomId, online: [...users.values()].sort((a, b) => a.name.localeCompare(b.name)) };
}

export function registerRoomHandlers(
  io: ChatServer,
  socket: ChatSocket,
  rooms: RoomService,
  log: FastifyBaseLogger,
) {
  const user = socket.data.user;

  socket.on(
    "room:join",
    handler(log, joinRoomSchema, async ({ roomId }) => {
      const room = await rooms.join(user.id, roomId);
      await socket.join(roomChannel(roomId));
      return { room, presence: await onlineUsers(io, roomId) };
    }),
  );

  socket.on(
    "room:leave",
    handler(log, joinRoomSchema, async ({ roomId }) => {
      await rooms.leave(user.id, roomId);
      // Leave on every tab of this user, not just this one.
      io.in(`user:${user.id}`).socketsLeave(roomChannel(roomId));
      return null;
    }),
  );
}
