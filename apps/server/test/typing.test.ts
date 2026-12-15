import type { AuthResponse, RoomDto, TypingDto } from "@chat/protocol";
import type { Socket } from "socket.io-client";
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TypingTracker } from "../src/typing/tracker.js";
import { eventually, record, sleep } from "./support/events.js";
import {
  createTestDatabase,
  TEST_DATABASE_URL,
  type TestDatabase,
} from "./support/test-database.js";
import { connectSocket, registerUser, startTestApp, type TestApp } from "./support/test-app.js";

const ana = { id: "u-ana", name: "Ana" };

describe("TypingTracker", () => {
  afterEach(() => vi.useRealTimers());

  function setup() {
    vi.useFakeTimers();
    const updates: TypingDto[] = [];
    const tracker = new TypingTracker((u) => updates.push(u), { throttleMs: 2000, expireMs: 5000 });
    return { tracker, updates, flags: () => updates.map((u) => u.isTyping) };
  }

  it("throttles repeated signals and expires after silence", () => {
    const { tracker, flags } = setup();
    tracker.set("s1", ana, "r1", true);
    vi.advanceTimersByTime(500);
    tracker.set("s1", ana, "r1", true); // within the throttle window: not re-broadcast
    expect(flags()).toEqual([true]);

    vi.advanceTimersByTime(2000);
    tracker.set("s1", ana, "r1", true); // window passed: broadcast again
    expect(flags()).toEqual([true, true]);

    vi.advanceTimersByTime(4999);
    expect(flags()).toEqual([true, true]); // each signal pushed the expiry back
    vi.advanceTimersByTime(1);
    expect(flags()).toEqual([true, true, false]);
  });

  it("stops explicitly and ignores stops without a start", () => {
    const { tracker, flags } = setup();
    tracker.set("s1", ana, "r1", false);
    expect(flags()).toEqual([]);
    tracker.set("s1", ana, "r1", true);
    tracker.set("s1", ana, "r1", false);
    vi.advanceTimersByTime(10_000);
    expect(flags()).toEqual([true, false]);
  });

  it("clears every room of a socket, or a single room", () => {
    const { tracker, updates } = setup();
    tracker.set("s1", ana, "r1", true);
    tracker.set("s1", ana, "r2", true);
    tracker.set("s2", ana, "r1", true);
    tracker.clear("s1", ana, "r2");
    tracker.clear("s1", ana);
    const stops = updates.filter((u) => !u.isTyping).map((u) => u.roomId);
    expect(stops).toEqual(["r2", "r1"]);
  });
});

describe.skipIf(!TEST_DATABASE_URL)("typing over sockets", () => {
  let database: TestDatabase;
  let server: TestApp;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    database = await createTestDatabase("typing");
    server = await startTestApp(database.url);
  });

  afterAll(async () => {
    sockets.forEach((socket) => socket.disconnect());
    await server?.app.close();
    await database?.drop();
  });

  async function tab(auth: AuthResponse, roomId?: string) {
    const socket = await connectSocket(server.url, auth.token);
    sockets.push(socket);
    if (roomId) await socket.emitWithAck("room:join", { roomId });
    return socket;
  }

  it("tells the others who is typing, and stops when the message is sent", async () => {
    const anaAuth = await registerUser(server.url, "Ana");
    const brunoAuth = await registerUser(server.url, "Bruno");
    const room = (await (
      await fetch(`${server.url}/api/rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${anaAuth.token}` },
        body: JSON.stringify({ name: "Typing" }),
      })
    ).json()) as RoomDto;

    const anaTab = await tab(anaAuth, room.id);
    const anaOtherTab = await tab(anaAuth, room.id);
    const bruno = await tab(brunoAuth, room.id);
    const outsider = await tab(await registerUser(server.url, "Eve"));
    const seenByBruno = record<TypingDto>(bruno, "typing:update");
    const seenByAnaOtherTab = record<TypingDto>(anaOtherTab, "typing:update");

    anaTab.emit("typing:set", { roomId: room.id, isTyping: true });
    outsider.emit("typing:set", { roomId: room.id, isTyping: true }); // not a member: ignored
    await eventually(() => seenByBruno.length === 1);
    expect(seenByBruno[0]).toEqual({
      roomId: room.id,
      user: { id: anaAuth.user.id, name: "Ana" },
      isTyping: true,
    });

    await anaTab.emitWithAck("message:send", {
      roomId: room.id,
      body: "Done!",
      clientId: randomUUID(),
    });
    await eventually(() => seenByBruno.length === 2);
    expect(seenByBruno[1]?.isTyping).toBe(false);

    await sleep(100);
    expect(seenByAnaOtherTab).toEqual([]); // nobody is told about their own typing
  });
});
