import { fail, ok, validationFailure, type Ack } from "@chat/protocol";
import type { FastifyBaseLogger } from "fastify";
import type { z } from "zod";
import { ChatError } from "../errors.js";

/**
 * Wrap a socket event handler: validate the payload with a zod schema, run the
 * handler and always answer through the acknowledgement with an ok/error result.
 * Unexpected errors are logged and reported generically, never leaked.
 */
export function handler<S extends z.ZodType, T>(
  log: FastifyBaseLogger,
  schema: S,
  run: (input: z.output<S>) => Promise<T>,
) {
  return async (input: unknown, ack?: Ack<T>) => {
    const respond = typeof ack === "function" ? ack : () => undefined;
    const parsed = schema.safeParse(input);
    if (!parsed.success) return respond(validationFailure(parsed.error));
    try {
      respond(ok(await run(parsed.data)));
    } catch (error) {
      if (error instanceof ChatError) return respond(fail(error.message));
      log.error(error, "socket handler failed");
      respond(fail("Something went wrong. Please try again."));
    }
  };
}
