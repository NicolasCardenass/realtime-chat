import { z } from "zod";

const csv = z.string().transform((value) =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean),
);

const DEV_SECRET = "dev-only-secret-change-me-in-production-0123456789";

const configSchema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    HOST: z.string().default("0.0.0.0"),
    PORT: z.coerce.number().int().min(0).max(65_535).default(4000),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
    CORS_ORIGINS: csv.default(["http://localhost:5173"]),
    DATABASE_URL: z.url().default("postgres://chat:chat@localhost:5432/chat"),
    /** When set, instances share events through Redis; required to run more than one. */
    REDIS_URL: z.url().optional(),
    /** Messages a user may send per 10 seconds, across all their tabs and instances. */
    MESSAGE_RATE_LIMIT: z.coerce.number().int().positive().default(10),
    /** Identifies this process in logs and health checks when several instances run. */
    INSTANCE_ID: z.string().default(() => `server-${process.pid}`),
    JWT_SECRET: z
      .string()
      .min(32, "JWT_SECRET must have at least 32 characters")
      .default(DEV_SECRET),
    /** Token lifetime in seconds (default: 7 days). */
    JWT_TTL_SECONDS: z.coerce
      .number()
      .int()
      .positive()
      .default(7 * 24 * 60 * 60),
  })
  .refine((config) => config.NODE_ENV !== "production" || config.JWT_SECRET !== DEV_SECRET, {
    message: "Set a real JWT_SECRET in production",
    path: ["JWT_SECRET"],
  });

export type Config = z.infer<typeof configSchema>;

/** Parse and validate configuration from environment variables, failing fast with a clear message. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = configSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map(
      (issue) => `${issue.path.join(".")}: ${issue.message}`,
    );
    throw new Error(`Invalid configuration:\n  ${problems.join("\n  ")}`);
  }
  return parsed.data;
}
