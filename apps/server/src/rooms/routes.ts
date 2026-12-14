import { createRoomSchema } from "@chat/protocol";
import type { FastifyInstance } from "fastify";
import type { createAuthGuard } from "../auth/guard.js";
import type { RoomService } from "./service.js";

export function registerRoomRoutes(
  app: FastifyInstance,
  rooms: RoomService,
  requireUser: ReturnType<typeof createAuthGuard>,
) {
  app.get("/api/rooms", async (request, reply) => {
    const user = await requireUser(request, reply);
    if (!user) return reply;
    return rooms.list(user.id);
  });

  app.post("/api/rooms", async (request, reply) => {
    const user = await requireUser(request, reply);
    if (!user) return reply;
    const parsed = createRoomSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "Invalid input",
        fieldErrors: { name: parsed.error.issues[0]?.message ?? "Invalid name" },
      });
    }
    return reply.status(201).send(await rooms.create(user.id, parsed.data.name));
  });
}
