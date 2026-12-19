import {
  LIMITS,
  type HistoryPage,
  type MessageDto,
  type ReadReceiptDto,
  type RoomDto,
  type UserDto,
} from "@chat/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import { request, useSocket } from "../lib/socket";
import { outboxFor, type OutboxEntry } from "./outbox";

/** A message on screen: confirmed by the server, still being sent, or refused. */
export type ChatMessage = MessageDto & { pending?: boolean; failed?: boolean; error?: string };

function fromOutbox(entry: OutboxEntry, author: { id: string; name: string }): ChatMessage {
  return {
    id: `pending-${entry.clientId}`,
    roomId: entry.roomId,
    author,
    body: entry.body.trim(),
    clientId: entry.clientId,
    createdAt: entry.createdAt,
    pending: true,
  };
}

/** Server history plus anything still queued locally for this room, without duplicates. */
function withQueued(messages: ChatMessage[], queued: ChatMessage[]): ChatMessage[] {
  const known = new Set(messages.map((m) => m.clientId));
  return [...messages, ...queued.filter((m) => !known.has(m.clientId))];
}

/**
 * Join a room and keep its messages in sync: first page of history, live
 * messages, older pages on demand, and optimistic sending.
 */
export function useRoom(roomId: string, me: { id: string; name: string }) {
  const { socket, status } = useSocket();
  const [room, setRoom] = useState<RoomDto>();
  const [initialPresence, setInitialPresence] = useState<UserDto[]>();
  /** Latest read receipt per user id. */
  const [receipts, setReceipts] = useState<Record<string, ReadReceiptDto>>({});
  const lastMarked = useRef<string | undefined>(undefined);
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
        setReceipts(
          Object.fromEntries(joined.receipts.map((receipt) => [receipt.userId, receipt])),
        );
        // After a reconnect this is also the resync: the newest page plus whatever is still queued.
        setMessages(
          withQueued(
            page.messages,
            outboxFor(me.id)
              .list(roomId)
              .map((entry) => fromOutbox(entry, me)),
          ),
        );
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
    const onRead = (receipt: ReadReceiptDto) => {
      if (receipt.roomId === roomId)
        setReceipts((current) => ({ ...current, [receipt.userId]: receipt }));
    };
    socket.on("message:new", onMessage);
    socket.on("read:update", onRead);
    return () => {
      active = false;
      socket.off("message:new", onMessage);
      socket.off("read:update", onRead);
    };
  }, [socket, status, roomId, me]);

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

  // Delivery results from the outbox (this tab's sends, or queued ones flushed after reconnecting).
  useEffect(
    () =>
      outboxFor(me.id).subscribe((event) => {
        if (event.type === "delivered" && event.message.roomId === roomId) {
          const saved = event.message;
          setMessages((current) =>
            current.some((m) => m.clientId === saved.clientId)
              ? current.map((m) => (m.clientId === saved.clientId ? saved : m))
              : [...current, saved],
          );
        }
        if (event.type === "rejected") {
          setMessages((current) =>
            current.map((m) =>
              m.clientId === event.clientId
                ? { ...m, pending: false, failed: true, error: event.error }
                : m,
            ),
          );
        }
      }),
    [me.id, roomId],
  );

  /**
   * Queue the message, show it right away and try to deliver it. Offline, it
   * simply waits in the outbox and goes out when the connection comes back.
   */
  const send = useCallback(
    (body: string, clientId: string = crypto.randomUUID()) => {
      const entry: OutboxEntry = { roomId, body, clientId, createdAt: new Date().toISOString() };
      const outbox = outboxFor(me.id);
      outbox.enqueue(entry);
      setMessages((current) => [
        ...current.filter((m) => m.clientId !== clientId),
        fromOutbox(entry, me),
      ]);
      if (socket?.connected) void outbox.flush(sendWith(socket));
    },
    [socket, roomId, me],
  );

  // Mark the newest message as read while the tab is visible.
  useEffect(() => {
    if (!socket || status !== "connected") return;
    const markLatest = () => {
      const latest = [...messages].reverse().find((m) => !m.pending && !m.failed);
      if (!latest || document.visibilityState !== "visible" || lastMarked.current === latest.id)
        return;
      lastMarked.current = latest.id;
      socket.emit("read:mark", { roomId, messageId: latest.id }, () => undefined);
    };
    markLatest();
    document.addEventListener("visibilitychange", markLatest);
    return () => document.removeEventListener("visibilitychange", markLatest);
  }, [socket, status, roomId, messages]);

  return {
    room,
    initialPresence,
    receipts,
    messages,
    error,
    hasOlder: cursor !== null,
    loadingOlder,
    loadOlder,
    send,
  };
}

/** Send one queued message; throws when no ack arrives in time (still offline). */
export function sendWith(socket: NonNullable<ReturnType<typeof useSocket>["socket"]>) {
  return (entry: OutboxEntry) =>
    socket.timeout(5000).emitWithAck("message:send", {
      roomId: entry.roomId,
      body: entry.body,
      clientId: entry.clientId,
    });
}
