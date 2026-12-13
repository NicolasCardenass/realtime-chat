import type { AddressInfo } from "node:net";
import { io as connect, type Socket } from "socket.io-client";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { TokenService } from "../src/auth/tokens.js";
import { buildApp, type App } from "../src/server.js";

let app: App | undefined;

async function start() {
  const config = loadConfig({ LOG_LEVEL: "silent", PORT: "0", INSTANCE_ID: "test-1" });
  app = await buildApp(config);
  await app.http.listen({ host: "127.0.0.1", port: 0 });
  const { port } = app.http.server.address() as AddressInfo;
  return { app, config, url: `http://127.0.0.1:${port}` };
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("server", () => {
  it("reports health with the instance id and connection count", async () => {
    const { url } = await start();
    const response = await fetch(`${url}/api/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: "ok",
      instance: "test-1",
      connections: 0,
    });
  });

  it("only accepts authenticated WebSocket connections", async () => {
    const { url, config } = await start();
    const connectWith = (token?: string) =>
      new Promise<Socket>((resolve, reject) => {
        const socket: Socket = connect(url, {
          transports: ["websocket"],
          forceNew: true,
          auth: { token },
        });
        socket.on("connect", () => resolve(socket));
        socket.on("connect_error", (error) => {
          socket.close();
          reject(error);
        });
      });

    await expect(connectWith()).rejects.toThrow("unauthorized");
    await expect(connectWith("not-a-jwt")).rejects.toThrow("unauthorized");

    const { token } = await new TokenService(config.JWT_SECRET, 60).sign({
      userId: "u1",
      name: "Ana",
    });
    const socket = await connectWith(token);
    const health = (await (await fetch(`${url}/api/health`)).json()) as { connections: number };
    expect(health.connections).toBe(1);
    socket.disconnect();
  });

  it("closes cleanly even when called twice", async () => {
    const { app } = await start();
    await Promise.all([app.close(), app.close()]);
    expect(app.http.server.listening).toBe(false);
  });
});

describe("config", () => {
  it("applies defaults and parses lists", () => {
    const config = loadConfig({ CORS_ORIGINS: "http://a.test, http://b.test" });
    expect(config.PORT).toBe(4000);
    expect(config.CORS_ORIGINS).toEqual(["http://a.test", "http://b.test"]);
  });

  it("fails fast with a readable message", () => {
    expect(() => loadConfig({ PORT: "abc" })).toThrow(/Invalid configuration:\n {2}PORT/);
  });
});

describe("production config", () => {
  it("refuses the development JWT secret", () => {
    expect(() => loadConfig({ NODE_ENV: "production" })).toThrow(/Set a real JWT_SECRET/);
    expect(() => loadConfig({ JWT_SECRET: "short" })).toThrow(/at least 32 characters/);
  });
});
