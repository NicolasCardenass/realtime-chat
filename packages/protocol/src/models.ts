/** Data shapes sent over the wire (dates as ISO 8601 strings). */

export type UserDto = {
  id: string;
  name: string;
};

export type RoomDto = {
  id: string;
  name: string;
  createdAt: string;
  memberCount: number;
  /** Whether the current user is a member. */
  joined: boolean;
  /** Messages from others newer than the current user's read receipt (0 if not a member). */
  unreadCount: number;
};

export type MessageDto = {
  id: string;
  roomId: string;
  author: UserDto;
  body: string;
  clientId: string;
  createdAt: string;
};

export type PresenceDto = {
  roomId: string;
  /** Users with at least one connected tab in the room. */
  online: UserDto[];
};

export type TypingDto = {
  roomId: string;
  user: UserDto;
  isTyping: boolean;
};

export type ReadReceiptDto = {
  roomId: string;
  userId: string;
  /** The newest message this user has read in the room. */
  messageId: string;
  readAt: string;
};

export type HistoryPage = {
  messages: MessageDto[];
  /** Pass as `before` to load older messages; null when there are none. */
  nextCursor: string | null;
};

export type AuthResponse = {
  /** Send as `Authorization: Bearer <token>` and in the socket handshake (`auth.token`). */
  token: string;
  expiresAt: string;
  user: UserDto;
};
