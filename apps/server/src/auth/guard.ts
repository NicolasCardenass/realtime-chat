import type { FastifyReply, FastifyRequest } from "fastify";
import type { TokenService } from "./tokens.js";

export type AuthUser = { id: string; name: string };

/** Resolve the user from the Bearer token, or reply 401 and return null. */
export function createAuthGuard(tokens: TokenService) {
  return async function requireUser(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<AuthUser | null> {
    const header = request.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : null;
    const claims = token ? await tokens.verify(token) : null;
    if (!claims) {
      await reply.status(401).send({ error: "Not authenticated" });
      return null;
    }
    return { id: claims.userId, name: claims.name };
  };
}
