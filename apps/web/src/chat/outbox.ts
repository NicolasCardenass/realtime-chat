import type { AckResult, MessageDto } from "@chat/protocol";

export type OutboxEntry = { roomId: string; body: string; clientId: string; createdAt: string };

type Sender = (entry: OutboxEntry) => Promise<AckResult<MessageDto>>;

type OutboxEvent =
  | { type: "delivered"; message: MessageDto }
  | { type: "rejected"; clientId: string; error: string }
  | { type: "changed" };

/**
 * Messages waiting to reach the server, persisted in localStorage so they
 * survive a lost connection, a reload or a closed laptop. Entries are sent in
 * order; each keeps its clientId, so a resend after an unclear failure (the
 * request went out but the ack never came back) can't create a duplicate.
 */
export class Outbox {
  private entries: OutboxEntry[];
  private readonly listeners = new Set<(event: OutboxEvent) => void>();
  private flushing: Promise<void> | null = null;

  constructor(
    private readonly storageKey: string,
    private readonly storage: Pick<Storage, "getItem" | "setItem"> = localStorage,
  ) {
    try {
      this.entries = JSON.parse(storage.getItem(storageKey) ?? "[]") as OutboxEntry[];
    } catch {
      this.entries = [];
    }
  }

  list(roomId?: string): OutboxEntry[] {
    return roomId ? this.entries.filter((entry) => entry.roomId === roomId) : [...this.entries];
  }

  enqueue(entry: OutboxEntry): void {
    this.entries = [...this.entries.filter((e) => e.clientId !== entry.clientId), entry];
    this.persist();
  }

  remove(clientId: string): void {
    this.entries = this.entries.filter((entry) => entry.clientId !== clientId);
    this.persist();
  }

  subscribe(listener: (event: OutboxEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Send queued messages in order. Stops at the first transport failure (still
   * offline) and leaves the rest queued; a rejection by the server (invalid,
   * rate limited) drops that message and reports it. Concurrent calls share one run.
   */
  flush(send: Sender): Promise<void> {
    if (this.flushing) return this.flushing;
    const run = this.deliver(send);
    this.flushing = run;
    // Cleared only after `flushing` was set: an empty outbox finishes synchronously.
    void run.finally(() => {
      if (this.flushing === run) this.flushing = null;
    });
    return run;
  }

  private async deliver(send: Sender): Promise<void> {
    while (this.entries.length > 0) {
      const entry = this.entries[0]!;
      let result: AckResult<MessageDto>;
      try {
        result = await send(entry);
      } catch {
        return; // no ack (timeout or disconnected): keep it for the next attempt
      }
      this.remove(entry.clientId);
      this.emit(
        result.ok
          ? { type: "delivered", message: result.data }
          : { type: "rejected", clientId: entry.clientId, error: result.error },
      );
    }
  }

  private persist() {
    this.storage.setItem(this.storageKey, JSON.stringify(this.entries));
    this.emit({ type: "changed" });
  }

  private emit(event: OutboxEvent) {
    for (const listener of this.listeners) listener(event);
  }
}

const outboxes = new Map<string, Outbox>();

/** One outbox per signed-in user (different accounts on one browser don't mix). */
export function outboxFor(userId: string): Outbox {
  let outbox = outboxes.get(userId);
  if (!outbox) {
    outbox = new Outbox(`chat.outbox.${userId}`);
    outboxes.set(userId, outbox);
  }
  return outbox;
}
