import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MessageList } from "./MessageList";
import type { ChatMessage } from "./useRoom";

const ana = { id: "u-ana", name: "Ana Souza" };

function message(n: number): ChatMessage {
  return {
    id: `m-${n}`,
    roomId: "r-1",
    author: ana,
    body: `Message ${n}`,
    clientId: `c-${n}`,
    createdAt: new Date(2026, 0, 1, 12, n).toISOString(),
  };
}

describe("MessageList", () => {
  const observe = vi.fn();

  beforeEach(() => {
    // jsdom has no layout: give every element a tall content height.
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(5000);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe = observe;
        disconnect = vi.fn();
      },
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("opens at the newest message when mounted with history already loaded", () => {
    render(
      <MessageList
        messages={[1, 2, 3].map(message)}
        meId="u-bruno"
        hasOlder
        loadingOlder={false}
        onLoadOlder={vi.fn()}
        onRetry={vi.fn()}
      />,
    );
    expect(screen.getByTestId("message-list").scrollTop).toBe(5000);
    expect(observe).toHaveBeenCalled();
  });
});
