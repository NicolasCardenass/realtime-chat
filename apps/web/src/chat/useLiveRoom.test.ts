import { describe, expect, it } from "vitest";
import { typingLabel } from "./useLiveRoom";

describe("typingLabel", () => {
  it("describes who is typing", () => {
    expect(typingLabel([])).toBe("");
    expect(typingLabel([{ name: "Ana" }])).toBe("Ana is typing…");
    expect(typingLabel([{ name: "Ana" }, { name: "Bruno" }])).toBe("Ana and Bruno are typing…");
    expect(typingLabel([{ name: "A" }, { name: "B" }, { name: "C" }])).toBe("3 people are typing…");
  });
});
