import { describe, expect, it } from "vitest";
import {
  fail,
  historyQuerySchema,
  LIMITS,
  ok,
  roomNameSchema,
  sendMessageSchema,
  validationFailure,
} from "./index.js";

const roomId = "6f1c2b9e-3a4d-4e5f-8a7b-1c2d3e4f5a6b";
const clientId = "0b7e8f9a-1c2d-4e3f-9a8b-7c6d5e4f3a2b";

describe("sendMessageSchema", () => {
  it("trims the body and normalises line endings", () => {
    const parsed = sendMessageSchema.parse({ roomId, clientId, body: "  hello\r\nworld  " });
    expect(parsed.body).toBe("hello\nworld");
  });

  it("rejects empty and oversized messages", () => {
    expect(sendMessageSchema.safeParse({ roomId, clientId, body: " \n " }).success).toBe(false);
    const long = "x".repeat(LIMITS.messageLength + 1);
    const result = sendMessageSchema.safeParse({ roomId, clientId, body: long });
    expect(result.error?.issues[0]?.message).toBe("Message must have at most 2000 characters");
  });

  it("requires UUIDs for the room and the client id", () => {
    const result = sendMessageSchema.safeParse({ roomId: "general", clientId: "1", body: "hi" });
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual(["roomId", "clientId"]);
  });
});

describe("historyQuerySchema", () => {
  it("defaults and coerces the page size", () => {
    expect(historyQuerySchema.parse({ roomId }).limit).toBe(50);
    expect(historyQuerySchema.parse({ roomId, limit: "20" }).limit).toBe(20);
    expect(historyQuerySchema.safeParse({ roomId, limit: 500 }).success).toBe(false);
  });
});

describe("roomNameSchema", () => {
  it("trims and checks the length", () => {
    expect(roomNameSchema.parse("  general ")).toBe("general");
    expect(roomNameSchema.safeParse("x").success).toBe(false);
  });
});

describe("ack helpers", () => {
  it("builds success and failure results", () => {
    expect(ok({ id: 1 })).toEqual({ ok: true, data: { id: 1 } });
    expect(fail("Room not found")).toEqual({ ok: false, error: "Room not found" });
  });

  it("maps validation errors to field errors", () => {
    const result = sendMessageSchema.safeParse({ roomId, clientId: "nope", body: "" });
    expect(validationFailure(result.error!)).toEqual({
      ok: false,
      error: "Invalid input",
      fieldErrors: {
        clientId: "Invalid UUID",
        body: "Message can't be empty",
      },
    });
  });
});

describe("auth schemas", () => {
  it("normalises emails", async () => {
    const { registerSchema } = await import("./index.js");
    const parsed = registerSchema.parse({
      name: " Ana ",
      email: " Ana@Chat.TEST ",
      password: "s3cret-pass",
    });
    expect(parsed).toEqual({ name: "Ana", email: "ana@chat.test", password: "s3cret-pass" });
  });

  it("rejects short passwords and bad emails", async () => {
    const { registerSchema } = await import("./index.js");
    const result = registerSchema.safeParse({ name: "Ana", email: "ana@", password: "123" });
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual(["email", "password"]);
  });
});
