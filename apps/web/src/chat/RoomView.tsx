import type { RoomDto } from "@chat/protocol";
import { useEffect, useMemo } from "react";
import { useParams } from "react-router";
import { useAuth } from "../auth/AuthContext";
import { useSocket } from "../lib/socket";
import { Composer } from "./Composer";
import { MessageList } from "./MessageList";
import { seenByMessage } from "./receipts";
import { RoomHeader } from "./RoomHeader";
import { typingLabel, useLiveRoom } from "./useLiveRoom";
import { useRoom } from "./useRoom";

type Props = {
  /** The room as listed in the sidebar (kept fresh), preferred over the copy from joining. */
  listed?: RoomDto;
  onRoomChanged: () => void;
};

export function RoomView({ listed, onRoomChanged }: Props) {
  const { roomId = "" } = useParams();
  const { user } = useAuth();
  const { status } = useSocket();
  const me = user!;
  const {
    room,
    initialPresence,
    receipts,
    messages,
    error,
    hasOlder,
    loadingOlder,
    loadOlder,
    send,
  } = useRoom(roomId, me);
  const { online, typing, signalTyping } = useLiveRoom(roomId, initialPresence);

  // Readers' names come from people seen in the room (authors and online users).
  const seenBy = useMemo(() => {
    const names = new Map<string, string>();
    for (const message of messages) names.set(message.author.id, message.author.name);
    for (const user of online) names.set(user.id, user.name);
    const byMessage = seenByMessage(messages, receipts, me.id);
    return new Map(
      [...byMessage].map(([messageId, ids]) => [
        messageId,
        ids.map((id) => ({ id, name: names.get(id) ?? "Someone" })),
      ]),
    );
  }, [messages, receipts, online, me.id]);

  // Joining adds a member: refresh the sidebar's counts. Presence changes may mean
  // someone new joined, so refresh then too.
  const onlineKey = online.map((u) => u.id).join(",");
  useEffect(() => {
    if (room) onRoomChanged();
  }, [room, onlineKey, onRoomChanged]);

  if (error) return <p className="m-auto text-sm text-red-600">{error}</p>;
  if (!room) return <p className="m-auto text-sm text-slate-400">Opening room…</p>;

  return (
    <section aria-label={`Room ${room.name}`} className="flex min-w-0 flex-1 flex-col">
      <RoomHeader room={listed ?? room} online={online} />
      <MessageList
        messages={messages}
        meId={me.id}
        hasOlder={hasOlder}
        loadingOlder={loadingOlder}
        onLoadOlder={() => void loadOlder()}
        onRetry={(message) => void send(message.body, message.clientId).catch(() => undefined)}
        seenBy={seenBy}
      />
      <p className="h-5 px-6 text-xs text-slate-500 italic" aria-live="polite">
        {typingLabel(typing)}
      </p>
      <Composer
        roomName={room.name}
        disabled={status !== "connected"}
        onSend={(body) => send(body)}
        onTyping={signalTyping}
      />
    </section>
  );
}
