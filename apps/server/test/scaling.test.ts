import type {
  AckResult,
  AuthResponse,
  MessageDto,
  PresenceDto,
  RoomDto,
  TypingDto,
} from "@chat/protocol";
import { randomUUID } from "node:crypto";
import type { Socket } from "socket.io-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eventually, record } from "./support/events.js";
import { redisAvailable, startRedis, type TestRedis } from "./support/redis.js";
import {
  createTestDatabase,
  TEST_DATABASE_URL,
  type TestDatabase,
} from "./support/test-database.js";
import { connectSocket, registerUser, startTestApp, type TestApp } from "./support/test-app.js";

/**
 * Two server instances share one database and one Redis, as they would behind a
 * load balancer. Users connected to different instances must see each other.
 */
describe.skipIf(!TEST_DATABASE_URL || !redisAvailable())("horizontal scaling", () => {
  let database: TestDatabase;
  let redis: TestRedis;
  let first: TestApp;
  let second: TestApp;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    database = await createTestDatabase("scaling");
    redis = await startRedis();
    first = await startTestApp(database.url, { REDIS_URL: redis.url, INSTANCE_ID: "first" });
    second = await startTestApp(database.url, { REDIS_URL: redis.url, INSTANCE_ID: "second" });
  });

  afterAll(async () => {
    sockets.forEach((socket) => socket.disconnect());
    await Promise.all([first?.app.close(), second?.app.close()]);
    await redis?.stop();
    await database?.drop();
  });

  async function join(server: TestApp, auth: AuthResponse, roomId: string) {
    const socket = await connectSocket(server.url, auth.token);
    sockets.push(socket);
    const ack = (await socket.emitWithAck("room:join", { roomId })) as AckResult<{
      presence: PresenceDto;
    }>;
    return { socket, presence: ack.ok ? ack.data.presence : undefined };
  }

  it("delivers messages, presence, typing and receipts across instances", async () => {
    const ana = await registerUser(first.url, "Ana");
    const bruno = await registerUser(second.url, "Bruno");
    const room = (await (
      await fetch(`${first.url}/api/rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${ana.token}` },
        body: JSON.stringify({ name: "Scaled" }),
      })
    ).json()) as RoomDto;

    const health = await Promise.all(
      [first, second].map(
        async (s) => (await (await fetch(`${s.url}/api/health`)).json()) as object,
      ),
    );
    expect(health).toEqual([
      expect.objectContaining({ instance: "first", redis: true }),
      expect.objectContaining({ instance: "second", redis: true }),
    ]);

    // Ana is connected to the first instance, Bruno to the second.
    const anaTab = await join(first, ana, room.id);
    const presenceSeenByAna = record<PresenceDto>(anaTab.socket, "presence:update");
    const brunoTab = await join(second, bruno, room.id);
    expect(brunoTab.presence?.online.map((u) => u.name)).toEqual(["Ana", "Bruno"]);
    await eventually(() => presenceSeenByAna.length > 0);

    const messagesForBruno = record<MessageDto>(brunoTab.socket, "message:new");
    const typingForBruno = record<TypingDto>(brunoTab.socket, "typing:update");
    anaTab.socket.emit("typing:set", { roomId: room.id, isTyping: true });
    await eventually(() => typingForBruno.length === 1);

    const sent = (await anaTab.socket.emitWithAck("message:send", {
      roomId: room.id,
      body: "Hello from the first server",
      clientId: randomUUID(),
    })) as AckResult<MessageDto>;
    await eventually(() => messagesForBruno.length === 1);
    expect(messagesForBruno[0]?.body).toBe("Hello from the first server");

    const receipts = record(anaTab.socket, "read:update");
    await brunoTab.socket.emitWithAck("read:mark", {
      roomId: room.id,
      messageId: sent.ok ? sent.data.id : "",
    });
    await eventually(() => receipts.length === 1);

    // Bruno leaving on the second instance updates Ana's presence on the first.
    brunoTab.socket.disconnect();
    await eventually(() => presenceSeenByAna.at(-1)?.online.length === 1);
    expect(presenceSeenByAna.at(-1)?.online.map((u) => u.name)).toEqual(["Ana"]);
  });
});
