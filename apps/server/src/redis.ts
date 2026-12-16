import { createAdapter } from "@socket.io/redis-adapter";
import type { FastifyBaseLogger } from "fastify";
import { createClient, type RedisClientType } from "redis";
import type { ChatServer } from "./server.js";

export type RedisConnection = { client: RedisClientType; close: () => Promise<void> };

export async function connectRedis(url: string, log: FastifyBaseLogger): Promise<RedisConnection> {
  const client: RedisClientType = createClient({ url });
  client.on("error", (error: unknown) => log.error(error, "redis error"));
  await client.connect();
  return { client, close: async () => void (await client.quit().catch(() => undefined)) };
}

/**
 * Connect Socket.IO to Redis so several server instances behave like one:
 * broadcasts, room membership queries (fetchSockets) and socketsLeave reach
 * sockets connected to any instance. Pub/sub needs its own subscriber connection.
 */
export async function attachRedisAdapter(
  io: ChatServer,
  redis: RedisClientType,
  log: FastifyBaseLogger,
): Promise<() => Promise<void>> {
  const sub = redis.duplicate();
  sub.on("error", (error: unknown) => log.error(error, "redis subscriber error"));
  await sub.connect();
  // Answer fetchSockets() and similar requests within 3 s even if an instance is slow.
  io.adapter(createAdapter(redis, sub, { requestsTimeout: 3000 }));
  log.info("socket.io redis adapter attached");
  return async () => void (await sub.quit().catch(() => undefined));
}
