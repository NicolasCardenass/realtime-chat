import type { TypingDto, UserDto } from "@chat/protocol";

export const TYPING_DEFAULTS = {
  /** Repeated "still typing" signals within this window aren't re-broadcast. */
  throttleMs: 2000,
  /** Without a new signal, the indicator turns off by itself after this long. */
  expireMs: 5000,
};

type Entry = { lastBroadcast: number; timer: NodeJS.Timeout };

/**
 * Typing state for the sockets of this server instance.
 *
 * Clients send typing:set on keystrokes; the tracker throttles them so a fast
 * typist doesn't flood the room, and expires the indicator if the client stops
 * without saying so (closed laptop, lost connection).
 */
export class TypingTracker {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly emit: (update: TypingDto) => void,
    private readonly options = TYPING_DEFAULTS,
    private readonly now: () => number = Date.now,
  ) {}

  private key(socketId: string, roomId: string) {
    return `${socketId}:${roomId}`;
  }

  set(socketId: string, user: UserDto, roomId: string, isTyping: boolean): void {
    const key = this.key(socketId, roomId);
    const entry = this.entries.get(key);

    if (!isTyping) {
      if (entry) this.stop(key, user, roomId);
      return;
    }

    if (entry) clearTimeout(entry.timer);
    const timer = setTimeout(() => this.stop(key, user, roomId), this.options.expireMs);
    timer.unref();

    const now = this.now();
    if (!entry || now - entry.lastBroadcast >= this.options.throttleMs) {
      this.entries.set(key, { lastBroadcast: now, timer });
      this.emit({ roomId, user, isTyping: true });
    } else {
      this.entries.set(key, { ...entry, timer });
    }
  }

  private stop(key: string, user: UserDto, roomId: string) {
    const entry = this.entries.get(key);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.entries.delete(key);
    this.emit({ roomId, user, isTyping: false });
  }

  /** Stop every indicator of a socket (it sent a message or disconnected). */
  clear(socketId: string, user: UserDto, roomId?: string): void {
    for (const key of [...this.entries.keys()]) {
      const [owner, room] = key.split(":") as [string, string];
      if (owner === socketId && (roomId === undefined || room === roomId)) {
        this.stop(key, user, room);
      }
    }
  }
}
