import type { PresenceDto, UserDto } from "@chat/protocol";
import type { ChatServer, ChatSocket } from "../server.js";
import { roomChannel } from "./service.js";

const ROOM_PREFIX = "room:";

/** Users with at least one socket in the room, across all server instances. */
export async function onlineUsers(io: ChatServer, roomId: string): Promise<PresenceDto> {
  const sockets = await io.in(roomChannel(roomId)).fetchSockets();
  const users = new Map<string, UserDto>();
  for (const socket of sockets) users.set(socket.data.user.id, socket.data.user);
  return { roomId, online: [...users.values()].sort((a, b) => a.name.localeCompare(b.name)) };
}

/**
 * Presence changes only when a user's *first* tab enters a room or their *last*
 * tab leaves it; opening a second tab or closing one of several isn't news.
 * Each update carries the full online list, so clients simply replace their copy.
 */
export class PresenceTracker {
  constructor(private readonly io: ChatServer) {}

  private async userTabsIn(roomId: string, userId: string): Promise<number> {
    const sockets = await this.io.in(roomChannel(roomId)).fetchSockets();
    return sockets.filter((socket) => socket.data.user.id === userId).length;
  }

  private async broadcast(roomId: string): Promise<PresenceDto> {
    const presence = await onlineUsers(this.io, roomId);
    this.io.to(roomChannel(roomId)).emit("presence:update", presence);
    return presence;
  }

  /** Call after the socket joined the room's channel. */
  async joined(socket: ChatSocket, roomId: string): Promise<PresenceDto> {
    if ((await this.userTabsIn(roomId, socket.data.user.id)) === 1) return this.broadcast(roomId);
    return onlineUsers(this.io, roomId);
  }

  /** Call after the user's sockets left the room's channel. */
  async left(userId: string, roomId: string): Promise<void> {
    if ((await this.userTabsIn(roomId, userId)) === 0) await this.broadcast(roomId);
  }

  /** Chat rooms a socket is currently in (capture this in the "disconnecting" event). */
  static roomsOf(socket: ChatSocket): string[] {
    return [...socket.rooms]
      .filter((room) => room.startsWith(ROOM_PREFIX))
      .map((room) => room.slice(ROOM_PREFIX.length));
  }
}
