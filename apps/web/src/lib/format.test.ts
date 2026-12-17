import { describe, expect, it } from "vitest";
import { initials, startsGroup } from "./format";

const msg = (author: string, createdAt: string) => ({ author: { id: author }, createdAt });

describe("startsGroup", () => {
  it("groups consecutive messages from the same author within five minutes", () => {
    expect(startsGroup(undefined, msg("a", "2026-12-17T10:00:00Z"))).toBe(true);
    expect(startsGroup(msg("a", "2026-12-17T10:00:00Z"), msg("a", "2026-12-17T10:04:00Z"))).toBe(
      false,
    );
    expect(startsGroup(msg("a", "2026-12-17T10:00:00Z"), msg("a", "2026-12-17T10:06:00Z"))).toBe(
      true,
    );
    expect(startsGroup(msg("a", "2026-12-17T10:00:00Z"), msg("b", "2026-12-17T10:00:30Z"))).toBe(
      true,
    );
  });
});

describe("initials", () => {
  it("takes up to two initials", () => {
    expect(initials("ana souza lima")).toBe("AS");
    expect(initials(" Bruno ")).toBe("B");
  });
});
