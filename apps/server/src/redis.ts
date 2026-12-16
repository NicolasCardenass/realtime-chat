import { createAdapter } from "@socket.io/redis-adapter";
import { createClient } from "redis";
import type { FastifyBaseLogger } from "fastify";
import type { ChatServer } from "./server.js";

/**
 * Connect Socket.IO to Redis so several server instances behave like one:
 * broadcasts, room membership queries (fetchSockets) and socketsLeave reach
 * sockets connected to any instance.
 */
export async function attachRedisAdapter(
  io: ChatServer,
  url: string,
  log: FastifyBaseLogger,
): Promise<() => Promise<void>> {
  const pub = createClient({ url });
  const sub = pub.duplicate();
  for (const client of [pub, sub]) {
    client.on("error", (error: unknown) => log.error(error, "redis error"));
  }
  await Promise.all([pub.connect(), sub.connect()]);
  // Answer fetchSockets() and similar requests within 3 s even if an instance is slow.
  io.adapter(createAdapter(pub, sub, { requestsTimeout: 3000 }));
  log.info("socket.io redis adapter attached");

  return async () => {
    await Promise.allSettled([pub.quit(), sub.quit()]);
  };
}
