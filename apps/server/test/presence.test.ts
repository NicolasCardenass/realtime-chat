import type { AuthResponse, PresenceDto, RoomDto } from "@chat/protocol";
import type { Socket } from "socket.io-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eventually, record, sleep } from "./support/events.js";
import {
  createTestDatabase,
  TEST_DATABASE_URL,
  type TestDatabase,
} from "./support/test-database.js";
import { connectSocket, registerUser, startTestApp, type TestApp } from "./support/test-app.js";

describe.skipIf(!TEST_DATABASE_URL)("presence", () => {
  let database: TestDatabase;
  let server: TestApp;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    database = await createTestDatabase("presence");
    server = await startTestApp(database.url);
  });

  afterAll(async () => {
    sockets.forEach((socket) => socket.disconnect());
    await server?.app.close();
    await database?.drop();
  });

  async function createRoom(owner: AuthResponse) {
    const response = await fetch(`${server.url}/api/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${owner.token}` },
      body: JSON.stringify({ name: "Presence" }),
    });
    return (await response.json()) as RoomDto;
  }

  async function tab(auth: AuthResponse, roomId: string) {
    const socket = await connectSocket(server.url, auth.token);
    sockets.push(socket);
    await socket.emitWithAck("room:join", { roomId });
    return socket;
  }

  const names = (update: PresenceDto | undefined) => update?.online.map((user) => user.name);

  it("announces users coming online and going offline", async () => {
    const ana = await registerUser(server.url, "Ana");
    const bruno = await registerUser(server.url, "Bruno");
    const room = await createRoom(ana);

    const anaTab = await tab(ana, room.id);
    const updates = record<PresenceDto>(anaTab, "presence:update");

    const brunoTab = await tab(bruno, room.id);
    await eventually(() => updates.length === 1);
    expect(names(updates[0])).toEqual(["Ana", "Bruno"]);

    brunoTab.disconnect();
    await eventually(() => updates.length === 2);
    expect(names(updates[1])).toEqual(["Ana"]);
  });

  it("ignores extra tabs: only the first and last tab change presence", async () => {
    const ana = await registerUser(server.url, "Ana");
    const bruno = await registerUser(server.url, "Bruno");
    const room = await createRoom(ana);
    const anaTab = await tab(ana, room.id);
    const updates = record<PresenceDto>(anaTab, "presence:update");

    const brunoFirst = await tab(bruno, room.id);
    const brunoSecond = await tab(bruno, room.id);
    await eventually(() => updates.length >= 1);
    brunoFirst.disconnect();
    await sleep(150);
    expect(updates.map(names)).toEqual([["Ana", "Bruno"]]); // still online in the second tab

    brunoSecond.disconnect();
    await eventually(() => updates.length === 2);
    expect(names(updates[1])).toEqual(["Ana"]);
  });

  it("updates presence when a user leaves the room on every tab", async () => {
    const ana = await registerUser(server.url, "Ana");
    const bruno = await registerUser(server.url, "Bruno");
    const room = await createRoom(ana);
    const anaTab = await tab(ana, room.id);
    const brunoTab = await tab(bruno, room.id);
    await tab(bruno, room.id);
    const updates = record<PresenceDto>(anaTab, "presence:update");

    await brunoTab.emitWithAck("room:leave", { roomId: room.id });
    await eventually(() => updates.length === 1);
    expect(names(updates[0])).toEqual(["Ana"]);
  });
});
