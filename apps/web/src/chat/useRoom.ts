import {
  LIMITS,
  type HistoryPage,
  type MessageDto,
  type RoomDto,
  type UserDto,
} from "@chat/protocol";
import { useCallback, useEffect, useState } from "react";
import { request, useSocket } from "../lib/socket";

/** A message on screen: confirmed by the server, or still being sent. */
export type ChatMessage = MessageDto & { pending?: boolean; failed?: boolean };

/**
 * Join a room and keep its messages in sync: first page of history, live
 * messages, older pages on demand, and optimistic sending.
 */
export function useRoom(roomId: string, me: { id: string; name: string }) {
  const { socket, status } = useSocket();
  const [room, setRoom] = useState<RoomDto>();
  const [initialPresence, setInitialPresence] = useState<UserDto[]>();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [loadingOlder, setLoadingOlder] = useState(false);

  // (Re)join when the room changes or the socket reconnects.
  useEffect(() => {
    if (!socket || status !== "connected") return;
    let active = true;
    (async () => {
      try {
        const joined = await request(socket.emitWithAck("room:join", { roomId }));
        const page = await request(socket.emitWithAck("message:history", { roomId }));
        if (!active) return;
        setRoom(joined.room);
        setInitialPresence(joined.presence.online);
        setMessages(page.messages);
        setCursor(page.nextCursor);
        setError(undefined);
      } catch (caught) {
        if (active) setError(caught instanceof Error ? caught.message : "Couldn't open the room");
      }
    })();

    const onMessage = (message: MessageDto) => {
      if (message.roomId !== roomId) return;
      setMessages((current) =>
        current.some((m) => m.id === message.id || m.clientId === message.clientId)
          ? current
          : [...current, message],
      );
    };
    socket.on("message:new", onMessage);
    return () => {
      active = false;
      socket.off("message:new", onMessage);
    };
  }, [socket, status, roomId]);

  const loadOlder = useCallback(async () => {
    if (!socket || !cursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page: HistoryPage = await request(
        socket.emitWithAck("message:history", {
          roomId,
          before: cursor,
          limit: LIMITS.historyPageSize,
        }),
      );
      setMessages((current) => [...page.messages, ...current]);
      setCursor(page.nextCursor);
    } finally {
      setLoadingOlder(false);
    }
  }, [socket, cursor, loadingOlder, roomId]);

  const send = useCallback(
    async (body: string, clientId: string = crypto.randomUUID()) => {
      // Show it immediately; the server's copy replaces it when the ack arrives.
      const optimistic: ChatMessage = {
        id: `pending-${clientId}`,
        roomId,
        author: me,
        body: body.trim(),
        clientId,
        createdAt: new Date().toISOString(),
        pending: true,
      };
      setMessages((current) => [...current.filter((m) => m.clientId !== clientId), optimistic]);
      try {
        if (!socket) throw new Error("Not connected");
        const saved = await request(socket.emitWithAck("message:send", { roomId, body, clientId }));
        setMessages((current) => current.map((m) => (m.clientId === clientId ? saved : m)));
      } catch (caught) {
        setMessages((current) =>
          current.map((m) =>
            m.clientId === clientId ? { ...m, pending: false, failed: true } : m,
          ),
        );
        throw caught;
      }
    },
    [socket, roomId, me],
  );

  return {
    room,
    initialPresence,
    messages,
    error,
    hasOlder: cursor !== null,
    loadingOlder,
    loadOlder,
    send,
  };
}
