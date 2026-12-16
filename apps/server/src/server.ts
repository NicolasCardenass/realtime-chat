import cors from "@fastify/cors";
import type { ClientToServerEvents, ServerToClientEvents } from "@chat/protocol";
import Fastify, { type FastifyInstance } from "fastify";
import { Server, type Socket } from "socket.io";
import { createAuthGuard } from "./auth/guard.js";
import { registerAuthRoutes } from "./auth/routes.js";
import { TokenService } from "./auth/tokens.js";
import type { Config } from "./config.js";
import { ChatError } from "./errors.js";
import { createDatabase, createPool, type Database } from "./database/client.js";
import { MessageService } from "./messages/service.js";
import { registerMessageHandlers } from "./messages/socket.js";
import { ReceiptService } from "./receipts/service.js";
import { attachRedisAdapter } from "./redis.js";
import { registerReceiptHandlers } from "./receipts/socket.js";
import { PresenceTracker } from "./rooms/presence.js";
import { registerRoomRoutes } from "./rooms/routes.js";
import { RoomService, roomChannel } from "./rooms/service.js";
import { registerRoomHandlers } from "./rooms/socket.js";
import { registerTypingHandlers } from "./typing/socket.js";
import { TypingTracker } from "./typing/tracker.js";

/** Data attached to each authenticated socket. */
export type SocketData = { user: { id: string; name: string } };

export type ChatServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

export type ChatSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

export type App = {
  http: FastifyInstance;
  io: ChatServer;
  db: Database;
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

  // Expected errors (room not found...) become JSON responses with their status code.
  http.setErrorHandler((error, request, reply) => {
    if (error instanceof ChatError) {
      return reply.status(error.statusCode).send({ error: error.message });
    }
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) request.log.error(error);
    return reply
      .status(status)
      .send({ error: status >= 500 ? "Internal server error" : (error as Error).message });
  });

  const pool = createPool(config.DATABASE_URL);
  const db = createDatabase(pool);
  const tokens = new TokenService(config.JWT_SECRET, config.JWT_TTL_SECONDS);
  registerAuthRoutes(http, db, tokens);
  const rooms = new RoomService(db);
  registerRoomRoutes(http, rooms, createAuthGuard(tokens));
  const messages = new MessageService(db, rooms);
  const receipts = new ReceiptService(db);

  const io: ChatServer = new Server(http.server, {
    path: "/socket.io",
    cors: { origin: config.CORS_ORIGINS, credentials: true },
    // Recover rooms and missed events after short disconnects (e.g. a flaky mobile network).
    connectionStateRecovery: { maxDisconnectionDuration: 2 * 60 * 1000 },
  });

  const closeRedis = config.REDIS_URL
    ? await attachRedisAdapter(io, config.REDIS_URL, http.log)
    : async () => undefined;

  const startedAt = Date.now();
  http.get("/api/health", async () => ({
    status: "ok",
    instance: config.INSTANCE_ID,
    redis: config.REDIS_URL !== undefined,
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    connections: io.engine.clientsCount,
  }));

  // Only authenticated sockets connect: the client sends its token in `auth.token`.
  io.use(async (socket, next) => {
    const token: unknown = socket.handshake.auth.token;
    const claims = typeof token === "string" ? await tokens.verify(token) : null;
    if (!claims) return next(new Error("unauthorized"));
    socket.data.user = { id: claims.userId, name: claims.name };
    next();
  });

  const presence = new PresenceTracker(io);
  // Typing updates go to everyone else in the room (the typist's other tabs included).
  const typing = new TypingTracker((update) => {
    io.to(roomChannel(update.roomId))
      .except(`user:${update.user.id}`)
      .emit("typing:update", update);
  });

  io.on("connection", (socket) => {
    http.log.debug({ socket: socket.id }, "socket connected");
    // A per-user channel reaches every tab the user has open, on any instance.
    void socket.join(`user:${socket.data.user.id}`);
    registerRoomHandlers(io, socket, rooms, presence, receipts, http.log);
    registerReceiptHandlers(io, socket, receipts, http.log);
    registerMessageHandlers(socket, messages, typing, http.log);
    registerTypingHandlers(socket, typing);
    // Rooms are already empty in "disconnect", so remember them while disconnecting.
    let joinedRooms: string[] = [];
    socket.on("disconnecting", () => {
      joinedRooms = PresenceTracker.roomsOf(socket);
    });
    socket.on("disconnect", (reason) => {
      http.log.debug({ socket: socket.id, reason }, "socket disconnected");
      for (const roomId of joinedRooms) {
        presence.left(socket.data.user.id, roomId).catch((error: unknown) => {
          http.log.error(error, "presence update failed");
        });
      }
    });
  });

  let closing: Promise<void> | undefined;
  return {
    http,
    io,
    db,
    close() {
      // io.close() also closes the underlying HTTP server, so Fastify must not close it again.
      closing ??= (async () => {
        await new Promise<void>((resolve) => io.close(() => resolve()));
        await http.close();
        await closeRedis();
        await pool.end();
      })();
      return closing;
    },
  };
}
