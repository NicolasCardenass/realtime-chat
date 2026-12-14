import type { AckResult, PresenceDto, RoomDto } from "@chat/protocol";
import type { Socket } from "socket.io-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createTestDatabase,
  TEST_DATABASE_URL,
  type TestDatabase,
} from "./support/test-database.js";
import { connectSocket, registerUser, startTestApp, type TestApp } from "./support/test-app.js";

type JoinResult = AckResult<{ room: RoomDto; presence: PresenceDto }>;

describe.skipIf(!TEST_DATABASE_URL)("rooms", () => {
  let database: TestDatabase;
  let server: TestApp;
  const sockets: Socket[] = [];

  const api = (path: string, token: string, init: RequestInit = {}) =>
    fetch(`${server.url}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    });

  async function socketFor(token: string) {
    const socket = await connectSocket(server.url, token);
    sockets.push(socket);
    return socket;
  }

  beforeAll(async () => {
    database = await createTestDatabase("rooms");
    server = await startTestApp(database.url);
  });

  afterAll(async () => {
    sockets.forEach((socket) => socket.disconnect());
    await server?.app.close();
    await database?.drop();
  });

  it("creates rooms and lists them with membership", async () => {
    const ana = await registerUser(server.url, "Ana");
    const bruno = await registerUser(server.url, "Bruno");

    const created = await api("/api/rooms", ana.token, {
      method: "POST",
      body: JSON.stringify({ name: "  General  " }),
    });
    expect(created.status).toBe(201);
    const room = (await created.json()) as RoomDto;
    expect(room).toMatchObject({ name: "General", memberCount: 1, joined: true });

    const forBruno = (await (await api("/api/rooms", bruno.token)).json()) as RoomDto[];
    expect(forBruno.find((r) => r.id === room.id)).toMatchObject({ joined: false, memberCount: 1 });
  });

  it("validates input and requires authentication", async () => {
    const ana = await registerUser(server.url, "Ana");
    const invalid = await api("/api/rooms", ana.token, {
      method: "POST",
      body: JSON.stringify({ name: "x" }),
    });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({
      fieldErrors: { name: expect.stringContaining("at least 2") },
    });
    expect((await fetch(`${server.url}/api/rooms`)).status).toBe(401);
  });

  it("joins and leaves rooms over the socket, reporting who is online", async () => {
    const ana = await registerUser(server.url, "Ana");
    const bruno = await registerUser(server.url, "Bruno");
    const room = (await (
      await api("/api/rooms", ana.token, {
        method: "POST",
        body: JSON.stringify({ name: "Design" }),
      })
    ).json()) as RoomDto;

    const anaSocket = await socketFor(ana.token);
    const brunoSocket = await socketFor(bruno.token);
    await anaSocket.emitWithAck("room:join", { roomId: room.id });
    const joined = (await brunoSocket.emitWithAck("room:join", { roomId: room.id })) as JoinResult;

    expect(joined.ok).toBe(true);
    if (!joined.ok) return;
    expect(joined.data.room).toMatchObject({ id: room.id, memberCount: 2, joined: true });
    expect(joined.data.presence.online.map((u) => u.name)).toEqual(["Ana", "Bruno"]);

    // Joining twice is harmless.
    const again = (await brunoSocket.emitWithAck("room:join", { roomId: room.id })) as JoinResult;
    expect(again.ok && again.data.room.memberCount).toBe(2);

    expect(await brunoSocket.emitWithAck("room:leave", { roomId: room.id })).toEqual({
      ok: true,
      data: null,
    });
    const rooms = (await (await api("/api/rooms", bruno.token)).json()) as RoomDto[];
    expect(rooms.find((r) => r.id === room.id)?.joined).toBe(false);
  });

  it("answers bad requests through the acknowledgement", async () => {
    const ana = await registerUser(server.url, "Ana");
    const socket = await socketFor(ana.token);

    expect(await socket.emitWithAck("room:join", { roomId: "general" })).toEqual({
      ok: false,
      error: "Invalid input",
      fieldErrors: { roomId: "Invalid UUID" },
    });
    expect(
      await socket.emitWithAck("room:join", { roomId: "00000000-0000-4000-8000-000000000000" }),
    ).toEqual({ ok: false, error: "Room not found" });
  });
});
