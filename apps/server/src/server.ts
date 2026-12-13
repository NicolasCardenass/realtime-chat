import cors from "@fastify/cors";
import type { ClientToServerEvents, ServerToClientEvents } from "@chat/protocol";
import Fastify, { type FastifyInstance } from "fastify";
import { Server } from "socket.io";
import type { Config } from "./config.js";

export type ChatServer = Server<ClientToServerEvents, ServerToClientEvents>;

export type App = {
  http: FastifyInstance;
  io: ChatServer;
  /** Stop accepting connections, close sockets and HTTP. Safe to call more than once. */
  close(): Promise<void>;
};

export async function buildApp(config: Config): Promise<App> {
  const http = Fastify({
    logger: { level: config.LOG_LEVEL },
    // Behind nginx in production; trust X-Forwarded-* for client IPs.
    trustProxy: true,
  });
  await http.register(cors, { origin: config.CORS_ORIGINS, credentials: true });

  const io: ChatServer = new Server(http.server, {
    path: "/socket.io",
    cors: { origin: config.CORS_ORIGINS, credentials: true },
    // Recover rooms and missed events after short disconnects (e.g. a flaky mobile network).
    connectionStateRecovery: { maxDisconnectionDuration: 2 * 60 * 1000 },
  });

  const startedAt = Date.now();
  http.get("/api/health", async () => ({
    status: "ok",
    instance: config.INSTANCE_ID,
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    connections: io.engine.clientsCount,
  }));

  io.on("connection", (socket) => {
    http.log.debug({ socket: socket.id }, "socket connected");
    socket.on("disconnect", (reason) => {
      http.log.debug({ socket: socket.id, reason }, "socket disconnected");
    });
  });

  let closing: Promise<void> | undefined;
  return {
    http,
    io,
    close() {
      // io.close() also closes the underlying HTTP server, so Fastify must not close it again.
      closing ??= (async () => {
        await new Promise<void>((resolve) => io.close(() => resolve()));
        await http.close();
      })();
      return closing;
    },
  };
}
