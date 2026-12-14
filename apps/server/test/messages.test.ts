import type { AckResult, AuthResponse, HistoryPage, MessageDto, RoomDto } from "@chat/protocol";
import { randomUUID } from "node:crypto";
import type { Socket } from "socket.io-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createTestDatabase,
  TEST_DATABASE_URL,
  type TestDatabase,
} from "./support/test-database.js";
import { connectSocket, registerUser, startTestApp, type TestApp } from "./support/test-app.js";

describe.skipIf(!TEST_DATABASE_URL)("messages", () => {
  let database: TestDatabase;
  let server: TestApp;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    database = await createTestDatabase("messages");
    server = await startTestApp(database.url);
  });

  afterAll(async () => {
    sockets.forEach((socket) => socket.disconnect());
    await server?.app.close();
    await database?.drop();
  });

  async function setup() {
    const ana = await registerUser(server.url, "Ana");
    const bruno = await registerUser(server.url, "Bruno");
    const response = await fetch(`${server.url}/api/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${ana.token}` },
      body: JSON.stringify({ name: "Team" }),
    });
    const room = (await response.json()) as RoomDto;
    const connect = async (auth: AuthResponse) => {
      const socket = await connectSocket(server.url, auth.token);
      sockets.push(socket);
      await socket.emitWithAck("room:join", { roomId: room.id });
      return socket;
    };
    return { room, ana: await connect(ana), bruno: await connect(bruno) };
  }

  const send = (socket: Socket, roomId: string, body: string, clientId = randomUUID()) =>
    socket.emitWithAck("message:send", { roomId, body, clientId }) as Promise<
      AckResult<MessageDto>
    >;

  it("broadcasts new messages to the other members", async () => {
    const { room, ana, bruno } = await setup();
    const received = new Promise<MessageDto>((resolve) => bruno.once("message:new", resolve));
    let echoed = false;
    ana.once("message:new", () => (echoed = true));

    const ack = await send(ana, room.id, "  Hello, team!  ");
    expect(ack.ok).toBe(true);
    const message = await received;
    expect(message).toMatchObject({
      roomId: room.id,
      body: "Hello, team!",
      author: { name: "Ana" },
    });
    expect(ack.ok && ack.data).toEqual(message);
    expect(echoed).toBe(false); // the sender's own socket gets the ack, not a broadcast
  });

  it("deduplicates retries with the same client id", async () => {
    const { room, ana, bruno } = await setup();
    let broadcasts = 0;
    bruno.on("message:new", () => broadcasts++);
    const clientId = randomUUID();

    const first = await send(ana, room.id, "Once", clientId);
    const retry = await send(ana, room.id, "Once", clientId);
    expect(first.ok && retry.ok && first.data.id === retry.data.id).toBe(true);

    const history = (await bruno.emitWithAck("message:history", {
      roomId: room.id,
    })) as AckResult<HistoryPage>;
    expect(history.ok && history.data.messages.map((m) => m.body)).toEqual(["Once"]);
    expect(broadcasts).toBe(1);
  });

  it("pages through history from newest to oldest", async () => {
    const { room, ana } = await setup();
    for (let n = 1; n <= 5; n++) await send(ana, room.id, `message ${n}`);

    const page = async (before?: string) => {
      const result = (await ana.emitWithAck("message:history", {
        roomId: room.id,
        limit: 2,
        before,
      })) as AckResult<HistoryPage>;
      if (!result.ok) throw new Error(result.error);
      return result.data;
    };
    const newest = await page();
    expect(newest.messages.map((m) => m.body)).toEqual(["message 4", "message 5"]);
    const middle = await page(newest.nextCursor!);
    expect(middle.messages.map((m) => m.body)).toEqual(["message 2", "message 3"]);
    const oldest = await page(middle.nextCursor!);
    expect(oldest.messages.map((m) => m.body)).toEqual(["message 1"]);
    expect(oldest.nextCursor).toBeNull();
  });

  it("only lets members read and write", async () => {
    const { room } = await setup();
    const outsider = await connectSocket(server.url, (await registerUser(server.url, "Eve")).token);
    sockets.push(outsider);

    const error = { ok: false, error: "Join the room before reading or sending messages" };
    expect(await send(outsider, room.id, "hi")).toEqual(error);
    expect(await outsider.emitWithAck("message:history", { roomId: room.id })).toEqual(error);
  });

  it("validates messages", async () => {
    const { room, ana } = await setup();
    const result = await send(ana, room.id, "   ");
    expect(result).toEqual({
      ok: false,
      error: "Invalid input",
      fieldErrors: { body: "Message can't be empty" },
    });
  });
});
