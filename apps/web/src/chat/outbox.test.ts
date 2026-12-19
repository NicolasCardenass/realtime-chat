import type { AckResult, MessageDto } from "@chat/protocol";
import { describe, expect, it, vi } from "vitest";
import { Outbox, type OutboxEntry } from "./outbox";

const entry = (n: number): OutboxEntry => ({
  roomId: "room-1",
  body: `message ${n}`,
  clientId: `client-${n}`,
  createdAt: `2026-12-19T10:00:0${n}Z`,
});

const saved = (e: OutboxEntry): MessageDto => ({
  id: `id-${e.clientId}`,
  roomId: e.roomId,
  author: { id: "u1", name: "Ana" },
  body: e.body,
  clientId: e.clientId,
  createdAt: e.createdAt,
});

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe("Outbox", () => {
  it("persists entries and survives a reload", () => {
    const storage = memoryStorage();
    const first = new Outbox("k", storage);
    first.enqueue(entry(1));
    first.enqueue(entry(2));
    first.enqueue(entry(1)); // re-queuing the same clientId moves it, doesn't duplicate

    const reloaded = new Outbox("k", storage);
    expect(reloaded.list().map((e) => e.clientId)).toEqual(["client-2", "client-1"]);
    expect(reloaded.list("other-room")).toEqual([]);
  });

  it("delivers in order and reports each result", async () => {
    const outbox = new Outbox("k", memoryStorage());
    [1, 2, 3].forEach((n) => outbox.enqueue(entry(n)));
    const events: string[] = [];
    outbox.subscribe((event) => {
      if (event.type === "delivered") events.push(`ok:${event.message.clientId}`);
      if (event.type === "rejected") events.push(`no:${event.clientId}:${event.error}`);
    });

    const send = vi.fn(async (e: OutboxEntry): Promise<AckResult<MessageDto>> =>
      e.clientId === "client-2" ? { ok: false, error: "Too fast" } : { ok: true, data: saved(e) },
    );
    await outbox.flush(send);

    expect(send.mock.calls.map(([e]) => e.clientId)).toEqual(["client-1", "client-2", "client-3"]);
    expect(events).toEqual(["ok:client-1", "no:client-2:Too fast", "ok:client-3"]);
    expect(outbox.list()).toEqual([]);
  });

  it("stops at a transport failure and keeps the rest queued", async () => {
    const outbox = new Outbox("k", memoryStorage());
    [1, 2].forEach((n) => outbox.enqueue(entry(n)));
    await outbox.flush(async () => {
      throw new Error("operation has timed out");
    });
    expect(outbox.list().map((e) => e.clientId)).toEqual(["client-1", "client-2"]);
  });

  it("shares one run between concurrent flushes", async () => {
    const outbox = new Outbox("k", memoryStorage());
    outbox.enqueue(entry(1));
    const send = vi.fn(async (e: OutboxEntry) => ({ ok: true as const, data: saved(e) }));
    await Promise.all([outbox.flush(send), outbox.flush(send)]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("can flush again after an empty run", async () => {
    const outbox = new Outbox("k", memoryStorage());
    const send = vi.fn(async (e: OutboxEntry) => ({ ok: true as const, data: saved(e) }));
    await outbox.flush(send); // nothing queued: finishes immediately
    outbox.enqueue(entry(1));
    await outbox.flush(send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(outbox.list()).toEqual([]);
  });

  it("ignores corrupt storage", () => {
    const storage = memoryStorage();
    storage.setItem("k", "{not json");
    expect(new Outbox("k", storage).list()).toEqual([]);
  });
});
