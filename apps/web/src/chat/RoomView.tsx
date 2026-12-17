import { useParams } from "react-router";
import { useAuth } from "../auth/AuthContext";
import { useSocket } from "../lib/socket";
import { Composer } from "./Composer";
import { MessageList } from "./MessageList";
import { useRoom } from "./useRoom";

export function RoomView() {
  const { roomId = "" } = useParams();
  const { user } = useAuth();
  const { status } = useSocket();
  const me = user!;
  const { room, messages, error, hasOlder, loadingOlder, loadOlder, send } = useRoom(roomId, me);

  if (error) return <p className="m-auto text-sm text-red-600">{error}</p>;
  if (!room) return <p className="m-auto text-sm text-slate-400">Opening room…</p>;

  return (
    <section aria-label={`Room ${room.name}`} className="flex min-w-0 flex-1 flex-col">
      <header className="flex items-center justify-between border-b border-slate-200 px-6 py-3">
        <div>
          <h1 className="font-semibold text-slate-900"># {room.name}</h1>
          <p className="text-xs text-slate-500">
            {room.memberCount} {room.memberCount === 1 ? "member" : "members"}
          </p>
        </div>
      </header>
      <MessageList
        messages={messages}
        meId={me.id}
        hasOlder={hasOlder}
        loadingOlder={loadingOlder}
        onLoadOlder={() => void loadOlder()}
        onRetry={(message) => void send(message.body, message.clientId).catch(() => undefined)}
      />
      <Composer
        roomName={room.name}
        disabled={status !== "connected"}
        onSend={(body) => send(body)}
      />
    </section>
  );
}
