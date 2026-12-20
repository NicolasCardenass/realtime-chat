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
import { MemoryRateLimiter, RedisRateLimiter, type RateLimiter } from "./ratelimit/limiter.js";
import { attachRedisAdapter, connectRedis } from "./redis.js";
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
  const rooms = new RoomService(db);
  registerRoomRoutes(http, rooms, createAuthGuard(tokens));
  const messages = new MessageService(db, rooms);
  const receipts = new ReceiptService(db);

  const io: ChatServer = new Server(http.server, {
    path: "/socket.io",
    // WebSocket only: one long-lived connection per client, so a load balancer can spread
    // clients over instances without sticky sessions (HTTP long-polling would need them).
    transports: ["websocket"],
    cors: { origin: config.CORS_ORIGINS, credentials: true },
    // Recover rooms and missed events after short disconnects (e.g. a flaky mobile network).
    connectionStateRecovery: { maxDisconnectionDuration: 2 * 60 * 1000 },
    // Messages are capped at 2,000 characters; refuse anything far bigger outright.
    maxHttpBufferSize: 64 * 1024,
  });

  // With Redis, instances share socket events and rate limits; without it, one instance runs alone.
  const redis = config.REDIS_URL ? await connectRedis(config.REDIS_URL, http.log) : undefined;
  const closeAdapter = redis
    ? await attachRedisAdapter(io, redis.client, http.log)
    : async () => undefined;
  const limiter = (prefix: string, rule: { limit: number; windowMs: number }): RateLimiter =>
    redis
      ? new RedisRateLimiter(redis.client, rule, `ratelimit:${prefix}`)
      : new MemoryRateLimiter(rule);
  const limits = {
    messages: limiter("messages", { limit: config.MESSAGE_RATE_LIMIT, windowMs: 10_000 }),
    logins: limiter("logins", { limit: 10, windowMs: 60_000 }),
  };
  registerAuthRoutes(http, db, tokens, limits.logins);

  const startedAt = Date.now();
  http.get("/api/health", async () => ({
    status: "ok",
    instance: config.INSTANCE_ID,
    redis: redis !== undefined,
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
    registerMessageHandlers(socket, messages, typing, limits.messages, http.log);
    registerTypingHandlers(socket, typing);
    // Rooms are already empty in "disconnect", so remember them while disconnecting.
    let joinedRooms: string[] = [];
    socket.on("disconnecting", () => {
      joinedRooms = PresenceTracker.roomsOf(socket);
    });
    socket.on("disconnect", (reason) => {
      http.log.debug({ socket: socket.id, reason }, "socket disconnected");
      // During shutdown the clients reconnect to another instance, which announces them again.
      if (shuttingDown) return;
      for (const roomId of joinedRooms) {
        presence.left(socket.data.user.id, roomId).catch((error: unknown) => {
          http.log.error(error, "presence update failed");
        });
      }
    });
  });

  let closing: Promise<void> | undefined;
  let shuttingDown = false;
  return {
    http,
    io,
    db,
    close() {
      // io.close() also closes the underlying HTTP server, so Fastify must not close it again.
      shuttingDown = true;
      closing ??= (async () => {
        await new Promise<void>((resolve) => io.close(() => resolve()));
        await http.close();
        await closeAdapter();
        await redis?.close();
        await pool.end();
      })();
      return closing;
    },
  };
}
