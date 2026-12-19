import { LIMITS } from "@chat/protocol";
import { useState } from "react";

type Props = {
  roomName: string;
  disabled: boolean;
  onSend: (body: string) => void;
  /** While offline, messages are queued and sent after reconnecting. */
  offline?: boolean;
  onTyping?: (isTyping: boolean) => void;
};

export function Composer({ roomName, disabled, onSend, onTyping, offline }: Props) {
  const [body, setBody] = useState("");
  const remaining = LIMITS.messageLength - body.length;

  function submit() {
    if (!body.trim() || remaining < 0) return;
    const text = body;
    setBody("");
    onTyping?.(false);
    onSend(text);
  }

  return (
    <form
      className="border-t border-slate-200 px-6 py-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <label htmlFor="composer" className="sr-only">
        Message #{roomName}
      </label>
      <div className="flex items-end gap-2 rounded-xl border border-slate-300 p-2 focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20">
        <textarea
          id="composer"
          rows={1}
          value={body}
          disabled={disabled}
          placeholder={`Message #${roomName}`}
          onChange={(event) => {
            setBody(event.target.value);
            onTyping?.(event.target.value.trim().length > 0);
          }}
          onBlur={() => onTyping?.(false)}
          onKeyDown={(event) => {
            // Enter sends; Shift+Enter adds a line break.
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
          }}
          className="max-h-40 min-h-9 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none field-sizing-content"
        />
        <button
          type="submit"
          disabled={disabled || !body.trim() || remaining < 0}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
        >
          Send
        </button>
      </div>
      <div className="mt-1 flex justify-between text-xs">
        <span className="text-amber-600" role="status">
          {offline ? "You're offline. Messages will be sent when the connection is back." : ""}
        </span>
        {remaining < 200 && (
          <span className={remaining < 0 ? "text-red-600" : "text-slate-400"}>{remaining}</span>
        )}
      </div>
    </form>
  );
}
