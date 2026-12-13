import type { AuthResponse } from "@chat/protocol";
import type { AddressInfo } from "node:net";
import { io as connect, type Socket } from "socket.io-client";
import { loadConfig } from "../../src/config.js";
import { buildApp, type App } from "../../src/server.js";

export type TestApp = { app: App; url: string };

export async function startTestApp(
  databaseUrl: string,
  env: Record<string, string> = {},
): Promise<TestApp> {
  const app = await buildApp(
    loadConfig({ LOG_LEVEL: "silent", DATABASE_URL: databaseUrl, INSTANCE_ID: "test", ...env }),
  );
  await app.http.listen({ host: "127.0.0.1", port: 0 });
  const { port } = app.http.server.address() as AddressInfo;
  return { app, url: `http://127.0.0.1:${port}` };
}

let counter = 0;

/** Register a fresh user through the API. */
export async function registerUser(url: string, name = "Test User"): Promise<AuthResponse> {
  counter += 1;
  const response = await fetch(`${url}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name,
      email: `user${counter}.${Date.now()}@chat.test`,
      password: "correct horse battery",
    }),
  });
  if (response.status !== 201) throw new Error(`register failed: ${response.status}`);
  return (await response.json()) as AuthResponse;
}

/** Connect an authenticated socket and wait until it's ready. */
export function connectSocket(url: string, token: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket: Socket = connect(url, {
      transports: ["websocket"],
      forceNew: true,
      auth: { token },
    });
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", reject);
  });
}
