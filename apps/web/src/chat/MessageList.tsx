import { useEffect, useLayoutEffect, useRef } from "react";
import { formatTime, initials, startsGroup } from "../lib/format";
import type { ChatMessage } from "./useRoom";

type SeenBy = Map<string, { id: string; name: string }[]>;

type Props = {
  messages: ChatMessage[];
  meId: string;
  hasOlder: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
  onRetry: (message: ChatMessage) => void;
  /** Readers whose receipt points at each message. */
  seenBy?: SeenBy;
};

export function MessageList({
  messages,
  meId,
  hasOlder,
  loadingOlder,
  onLoadOlder,
  onRetry,
  seenBy,
}: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  // Starts empty even when the list mounts with messages already loaded, so the first
  // layout pass scrolls to the newest one. Otherwise the view would open at the top, the
  // sentinel would be visible and older pages would load before the user scrolled at all.
  const previous = useRef<{ first?: string; last?: string; height: number }>({ height: 0 });

  // Keep the view steady: stick to the bottom for new messages (if already near it),
  // and keep the same message in view when older ones are added above.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const before = previous.current;
    const first = messages[0]?.id;
    const last = messages.at(-1)?.id;
    if (before.first && first !== before.first && last === before.last) {
      el.scrollTop += el.scrollHeight - before.height; // older page prepended
    } else if (last !== before.last) {
      const nearBottom =
        el.scrollHeight - el.scrollTop - el.clientHeight < 200 || before.height === 0;
      const mine = messages.at(-1)?.author.id === meId;
      if (nearBottom || mine) el.scrollTop = el.scrollHeight;
    }
    previous.current = { first, last, height: el.scrollHeight };
  }, [messages, meId]);

  // Infinite scroll: load older messages when the top sentinel becomes visible.
  useEffect(() => {
    const target = sentinel.current;
    if (!target || !hasOlder) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onLoadOlder();
      },
      { root: scroller.current, rootMargin: "200px 0px 0px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasOlder, onLoadOlder]);

  return (
    <div ref={scroller} className="flex-1 overflow-y-auto px-6 py-4" data-testid="message-list">
      <div ref={sentinel} />
      {loadingOlder && (
        <p className="py-2 text-center text-xs text-slate-400">Loading older messages…</p>
      )}
      {!hasOlder && messages.length > 0 && (
        <p className="py-4 text-center text-xs text-slate-400">
          This is the beginning of the room.
        </p>
      )}
      {messages.length === 0 && (
        <p className="py-10 text-center text-sm text-slate-400">No messages yet. Say hi!</p>
      )}
      <ol className="space-y-0.5" aria-label="Messages">
        {messages.map((message, index) => {
          const first = startsGroup(messages[index - 1], message);
          return (
            <li key={message.clientId} className={`flex gap-3 ${first ? "mt-3" : ""}`}>
              <div className="w-9 shrink-0">
                {first && (
                  <span
                    aria-hidden
                    className={`grid size-9 place-items-center rounded-full text-xs font-semibold text-white ${
                      message.author.id === meId ? "bg-indigo-500" : "bg-slate-500"
                    }`}
                  >
                    {initials(message.author.name)}
                  </span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                {first && (
                  <p className="text-sm">
                    <span className="font-semibold text-slate-900">{message.author.name}</span>{" "}
                    <time dateTime={message.createdAt} className="text-xs text-slate-400">
                      {formatTime(message.createdAt)}
                    </time>
                  </p>
                )}
                {/* Rendered as text, never as HTML. */}
                <p
                  className={`text-sm break-words whitespace-pre-wrap ${
                    message.pending
                      ? "text-slate-400"
                      : message.failed
                        ? "text-red-600"
                        : "text-slate-800"
                  }`}
                >
                  {message.body}
                </p>
                {seenBy?.get(message.id) && (
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Seen by{" "}
                    {seenBy
                      .get(message.id)!
                      .map((user) => user.name)
                      .join(", ")}
                  </p>
                )}
                {message.pending && <p className="text-[11px] text-slate-400">Sending…</p>}
                {message.failed && (
                  <button
                    type="button"
                    onClick={() => onRetry(message)}
                    className="text-xs font-medium text-red-600 underline"
                  >
                    Not sent{message.error ? ` (${message.error})` : ""} — retry
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
