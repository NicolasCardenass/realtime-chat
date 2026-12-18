import { describe, expect, it } from "vitest";
import { seenByMessage } from "./receipts";

const receipt = (userId: string, messageId: string) => ({
  roomId: "r",
  userId,
  messageId,
  readAt: "2026-12-18T10:00:00Z",
});

describe("seenByMessage", () => {
  const messages = [
    { id: "m1", author: { id: "me" } },
    { id: "m2", author: { id: "bruno" } },
    { id: "m3", author: { id: "me" } },
  ];

  it("places each reader under the message they read up to", () => {
    const seen = seenByMessage(
      messages,
      { bruno: receipt("bruno", "m3"), carla: receipt("carla", "m1"), dani: receipt("dani", "m3") },
      "me",
    );
    expect(Object.fromEntries(seen)).toEqual({ m3: ["bruno", "dani"], m1: ["carla"] });
  });

  it("skips me, authors reading their own message and unloaded messages", () => {
    const seen = seenByMessage(
      messages,
      { me: receipt("me", "m3"), bruno: receipt("bruno", "m2"), carla: receipt("carla", "old") },
      "me",
    );
    expect(seen.size).toBe(0);
  });
});
