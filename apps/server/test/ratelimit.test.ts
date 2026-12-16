import type { AckResult, RoomDto } from "@chat/protocol";
import { randomUUID } from "node:crypto";
import { createClient, type RedisClientType } from "redis";
import type { Socket } from "socket.io-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MemoryRateLimiter, RedisRateLimiter } from "../src/ratelimit/limiter.js";
import { redisAvailable, startRedis, type TestRedis } from "./support/redis.js";
import {
  createTestDatabase,
  TEST_DATABASE_URL,
  type TestDatabase,
} from "./support/test-database.js";
import { connectSocket, registerUser, startTestApp, type TestApp } from "./support/test-app.js";

describe("MemoryRateLimiter", () => {
  it("allows up to the limit per window, then reports when to retry", async () => {
    let now = 0;
    const limiter = new MemoryRateLimiter({ limit: 2, windowMs: 1000 }, () => now);
    expect((await limiter.hit("a")).allowed).toBe(true);
    expect(await limiter.hit("a")).toEqual({ allowed: true, retryAfterMs: 0, remaining: 0 });
    now = 400;
    expect(await limiter.hit("a")).toEqual({ allowed: false, retryAfterMs: 600, remaining: 0 });
    expect((await limiter.hit("b")).allowed).toBe(true); // keys are independent
    now = 1000;
    expect((await limiter.hit("a")).allowed).toBe(true); // new window
  });
});

describe.skipIf(!redisAvailable())("RedisRateLimiter", () => {
  let redis: TestRedis;
  let client: RedisClientType;

  beforeAll(async () => {
    redis = await startRedis();
    client = createClient({ url: redis.url });
    await client.connect();
  });

  afterAll(async () => {
    await client?.quit();
    await redis?.stop();
  });

  it("shares the count between limiters (i.e. between instances)", async () => {
    const rule = { limit: 3, windowMs: 5000 };
    const first = new RedisRateLimiter(client, rule, "test");
    const second = new RedisRateLimiter(client, rule, "test");
    const results = [];
    for (const limiter of [first, second, first, second]) results.push(await limiter.hit("user-1"));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false]);
    expect(results[3]!.retryAfterMs).toBeGreaterThan(0);
    expect(results[3]!.retryAfterMs).toBeLessThanOrEqual(5000);
  });
});

describe.skipIf(!TEST_DATABASE_URL)("limits in the API", () => {
  let database: TestDatabase;
  let server: TestApp;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    database = await createTestDatabase("limits");
    server = await startTestApp(database.url, { MESSAGE_RATE_LIMIT: "3" });
  });

  afterAll(async () => {
    sockets.forEach((socket) => socket.disconnect());
    await server?.app.close();
    await database?.drop();
  });

  it("slows down users who flood a room", async () => {
    const ana = await registerUser(server.url, "Ana");
    const room = (await (
      await fetch(`${server.url}/api/rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${ana.token}` },
        body: JSON.stringify({ name: "Flood" }),
      })
    ).json()) as RoomDto;
    const socket = await connectSocket(server.url, ana.token);
    sockets.push(socket);
    await socket.emitWithAck("room:join", { roomId: room.id });

    const results: AckResult<unknown>[] = [];
    for (let n = 0; n < 4; n++) {
      results.push(
        await socket.emitWithAck("message:send", {
          roomId: room.id,
          body: `#${n}`,
          clientId: randomUUID(),
        }),
      );
    }
    expect(results.map((r) => r.ok)).toEqual([true, true, true, false]);
    expect(results[3]).toMatchObject({
      error: expect.stringMatching(/too fast\. Try again in \d+s\./),
    });
  });

  it("limits login attempts per client", async () => {
    const attempt = () =>
      fetch(`${server.url}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "victim@chat.test", password: "guess" }),
      });
    const statuses = [];
    for (let n = 0; n < 11; n++) statuses.push((await attempt()).status);
    expect(statuses.slice(0, 10).every((status) => status === 401)).toBe(true);
    const blocked = await attempt();
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("refuses oversized socket payloads", async () => {
    const ana = await registerUser(server.url, "Ana");
    const socket = await connectSocket(server.url, ana.token);
    sockets.push(socket);
    const closed = new Promise<string>((resolve) => socket.once("disconnect", resolve));
    socket.emit("typing:set", {
      roomId: randomUUID(),
      isTyping: true,
      padding: "x".repeat(100_000),
    });
    expect(await closed).toBe("transport close");
  });
});
