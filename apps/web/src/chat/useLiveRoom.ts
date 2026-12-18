import type { PresenceDto, TypingDto, UserDto } from "@chat/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSocket } from "../lib/socket";

/** The server expires typing after 5 s; this is a safety net if its "stopped" event is missed. */
const TYPING_TTL_MS = 6000;
/** Send "still typing" at most this often while keys are being pressed. */
const TYPING_SIGNAL_MS = 1500;

/** Who's online and who's typing in a room, plus a throttled `setTyping` for the composer. */
export function useLiveRoom(roomId: string, initialPresence: UserDto[] | undefined) {
  const { socket } = useSocket();
  // Live updates win; until the first one arrives, use the list from joining.
  const [liveOnline, setOnline] = useState<UserDto[] | null>(null);
  const online = liveOnline ?? initialPresence ?? [];
  const [typing, setTyping] = useState<UserDto[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const lastSignal = useRef(0);
  const typingNow = useRef(false);

  useEffect(() => {
    if (!socket) return;
    const pending = timers.current;
    const removeTyping = (userId: string) => {
      clearTimeout(pending.get(userId));
      pending.delete(userId);
      setTyping((current) => current.filter((user) => user.id !== userId));
    };

    const onPresence = (presence: PresenceDto) => {
      if (presence.roomId !== roomId) return;
      setOnline(presence.online);
      // Someone who went offline can't still be typing.
      const ids = new Set(presence.online.map((user) => user.id));
      for (const userId of pending.keys()) if (!ids.has(userId)) removeTyping(userId);
    };
    const onTyping = (update: TypingDto) => {
      if (update.roomId !== roomId) return;
      if (!update.isTyping) return removeTyping(update.user.id);
      clearTimeout(pending.get(update.user.id));
      pending.set(
        update.user.id,
        setTimeout(() => removeTyping(update.user.id), TYPING_TTL_MS),
      );
      setTyping((current) =>
        current.some((user) => user.id === update.user.id) ? current : [...current, update.user],
      );
    };

    socket.on("presence:update", onPresence);
    socket.on("typing:update", onTyping);
    return () => {
      socket.off("presence:update", onPresence);
      socket.off("typing:update", onTyping);
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
    };
  }, [socket, roomId]);

  const signalTyping = useCallback(
    (isTyping: boolean) => {
      if (!socket) return;
      const now = Date.now();
      if (isTyping && typingNow.current && now - lastSignal.current < TYPING_SIGNAL_MS) return;
      if (!isTyping && !typingNow.current) return;
      typingNow.current = isTyping;
      lastSignal.current = now;
      socket.emit("typing:set", { roomId, isTyping });
    },
    [socket, roomId],
  );

  return { online, typing, signalTyping };
}

/** "Ana is typing…", "Ana and Bruno are typing…", "3 people are typing…" */
export function typingLabel(users: { name: string }[]): string {
  if (users.length === 0) return "";
  if (users.length === 1) return `${users[0]!.name} is typing…`;
  if (users.length === 2) return `${users[0]!.name} and ${users[1]!.name} are typing…`;
  return `${users.length} people are typing…`;
}
