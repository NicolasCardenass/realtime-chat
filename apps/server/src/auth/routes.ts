import { loginSchema, registerSchema, type AuthResponse, type UserDto } from "@chat/protocol";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { z } from "zod";
import type { Database } from "../database/client.js";
import { users } from "../database/schema.js";
import { hashPassword, verifyPassword } from "./password.js";
import type { RateLimiter } from "../ratelimit/limiter.js";
import type { TokenService } from "./tokens.js";

const UNIQUE_VIOLATION = "23505";

// Verified against when the email doesn't exist, so both cases take the same time.
const DUMMY_HASH = await hashPassword("timing-equaliser");

function validationError(reply: FastifyReply, error: z.ZodError) {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
  return reply.status(400).send({ error: "Invalid input", fieldErrors });
}

export function bearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  return header?.startsWith("Bearer ") ? header.slice(7).trim() : null;
}

export function registerAuthRoutes(
  app: FastifyInstance,
  db: Database,
  tokens: TokenService,
  loginLimiter: RateLimiter,
) {
  async function respond(user: UserDto): Promise<AuthResponse> {
    const { token, expiresAt } = await tokens.sign({ userId: user.id, name: user.name });
    return { token, expiresAt: expiresAt.toISOString(), user };
  }

  app.post("/api/auth/register", async (request, reply) => {
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) return validationError(reply, parsed.error);
    const { name, email, password } = parsed.data;
    try {
      const [user] = await db
        .insert(users)
        .values({ name, email, passwordHash: await hashPassword(password) })
        .returning({ id: users.id, name: users.name });
      return reply.status(201).send(await respond(user!));
    } catch (error) {
      if ((error as { cause?: { code?: string } }).cause?.code === UNIQUE_VIOLATION) {
        return reply.status(409).send({
          error: "An account with this email already exists",
          fieldErrors: { email: "Already registered" },
        });
      }
      throw error;
    }
  });

  app.post("/api/auth/login", async (request, reply) => {
    // Slow down password guessing: 10 attempts per minute per client IP.
    const limit = await loginLimiter.hit(request.ip);
    if (!limit.allowed) {
      return reply
        .status(429)
        .header("Retry-After", Math.ceil(limit.retryAfterMs / 1000))
        .send({ error: "Too many login attempts. Try again in a minute." });
    }
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) return validationError(reply, parsed.error);
    const { email, password } = parsed.data;
    const [user] = await db
      .select({ id: users.id, name: users.name, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(sql`lower(${users.email})`, email));
    const valid = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !valid) {
      return reply.status(401).send({ error: "Invalid email or password" });
    }
    return respond({ id: user.id, name: user.name });
  });

  app.get("/api/auth/me", async (request, reply) => {
    const token = bearerToken(request);
    const claims = token ? await tokens.verify(token) : null;
    if (!claims) return reply.status(401).send({ error: "Not authenticated" });
    const [user] = await db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(eq(users.id, claims.userId));
    if (!user) return reply.status(401).send({ error: "Not authenticated" });
    return user;
  });
}
