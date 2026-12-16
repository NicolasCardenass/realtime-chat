import type { AckResult, AuthResponse, MessageDto, ReadReceiptDto, RoomDto } from "@chat/protocol";
import { randomUUID } from "node:crypto";
import type { Socket } from "socket.io-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eventually, record, sleep } from "./support/events.js";
import {
  createTestDatabase,
  TEST_DATABASE_URL,
  type TestDatabase,
} from "./support/test-database.js";
import { connectSocket, registerUser, startTestApp, type TestApp } from "./support/test-app.js";

describe.skipIf(!TEST_DATABASE_URL)("read receipts", () => {
  let database: TestDatabase;
  let server: TestApp;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    database = await createTestDatabase("receipts");
    server = await startTestApp(database.url);
  });

  afterAll(async () => {
    sockets.forEach((socket) => socket.disconnect());
    await server?.app.close();
    await database?.drop();
  });

  const rooms = async (auth: AuthResponse) =>
    (await (
      await fetch(`${server.url}/api/rooms`, { headers: { Authorization: `Bearer ${auth.token}` } })
    ).json()) as RoomDto[];

  async function setup() {
    const ana = await registerUser(server.url, "Ana");
    const bruno = await registerUser(server.url, "Bruno");
    const room = (await (
      await fetch(`${server.url}/api/rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${ana.token}` },
        body: JSON.stringify({ name: "Receipts" }),
      })
    ).json()) as RoomDto;
    const connect = async (auth: AuthResponse) => {
      const socket = await connectSocket(server.url, auth.token);
      sockets.push(socket);
      await socket.emitWithAck("room:join", { roomId: room.id });
      return socket;
    };
    const anaSocket = await connect(ana);
    const brunoSocket = await connect(bruno);
    const sent: MessageDto[] = [];
    for (const body of ["one", "two", "three"]) {
      const ack = (await anaSocket.emitWithAck("message:send", {
        roomId: room.id,
        body,
        clientId: randomUUID(),
      })) as AckResult<MessageDto>;
      if (ack.ok) sent.push(ack.data);
    }
    return { ana, bruno, room, anaSocket, brunoSocket, sent };
  }

  it("counts unread messages from others and clears them when read", async () => {
    const { ana, bruno, room, brunoSocket, anaSocket, sent } = await setup();
    const unread = async (auth: AuthResponse) =>
      (await rooms(auth)).find((r) => r.id === room.id)?.unreadCount;

    expect(await unread(bruno)).toBe(3);
    expect(await unread(ana)).toBe(0); // your own messages are never unread

    const updates = record<ReadReceiptDto>(anaSocket, "read:update");
    const ack = (await brunoSocket.emitWithAck("read:mark", {
      roomId: room.id,
      messageId: sent[1]!.id,
    })) as AckResult<ReadReceiptDto>;
    expect(ack).toMatchObject({
      ok: true,
      data: { userId: bruno.user.id, messageId: sent[1]!.id },
    });
    expect(await unread(bruno)).toBe(1);

    await eventually(() => updates.length === 1);
    expect(updates[0]).toMatchObject({
      roomId: room.id,
      userId: bruno.user.id,
      messageId: sent[1]!.id,
    });
  });

  it("never moves a receipt backwards", async () => {
    const { bruno, room, brunoSocket, anaSocket, sent } = await setup();
    await brunoSocket.emitWithAck("read:mark", { roomId: room.id, messageId: sent[2]!.id });
    const updates = record<ReadReceiptDto>(anaSocket, "read:update");

    const older = (await brunoSocket.emitWithAck("read:mark", {
      roomId: room.id,
      messageId: sent[0]!.id,
    })) as AckResult<ReadReceiptDto>;
    expect(older.ok && older.data.messageId).toBe(sent[2]!.id);
    await sleep(100);
    expect(updates).toEqual([]); // nothing changed, nothing broadcast

    expect((await rooms(bruno)).find((r) => r.id === room.id)?.unreadCount).toBe(0);
  });

  it("includes existing receipts when joining a room", async () => {
    const { bruno, room, brunoSocket, sent } = await setup();
    await brunoSocket.emitWithAck("read:mark", { roomId: room.id, messageId: sent[0]!.id });

    const late = await connectSocket(server.url, bruno.token);
    sockets.push(late);
    const joined = (await late.emitWithAck("room:join", { roomId: room.id })) as AckResult<{
      receipts: ReadReceiptDto[];
    }>;
    expect(joined.ok && joined.data.receipts).toEqual([
      expect.objectContaining({ userId: bruno.user.id, messageId: sent[0]!.id }),
    ]);
  });

  it("rejects messages from other rooms and non-members", async () => {
    const first = await setup();
    const second = await setup();
    expect(
      await first.brunoSocket.emitWithAck("read:mark", {
        roomId: first.room.id,
        messageId: second.sent[0]!.id,
      }),
    ).toEqual({ ok: false, error: "Message not found in this room" });

    const outsider = await connectSocket(server.url, (await registerUser(server.url, "Eve")).token);
    sockets.push(outsider);
    expect(
      await outsider.emitWithAck("read:mark", {
        roomId: first.room.id,
        messageId: first.sent[0]!.id,
      }),
    ).toEqual({ ok: false, error: "Join the room before marking messages as read" });
  });
});
