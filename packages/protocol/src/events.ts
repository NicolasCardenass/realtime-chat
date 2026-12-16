import type { z } from "zod";
import type {
  HistoryQuery,
  JoinRoomInput,
  MarkReadInput,
  SendMessageInput,
  TypingInput,
} from "./schemas.js";
import type {
  HistoryPage,
  MessageDto,
  PresenceDto,
  ReadReceiptDto,
  RoomDto,
  TypingDto,
} from "./models.js";

/**
 * Every client request is answered through a Socket.IO acknowledgement with
 * this shape, so callers can `await` an emit and handle errors uniformly.
 */
export type AckResult<T> =
  { ok: true; data: T } | { ok: false; error: string; fieldErrors?: Record<string, string> };

export type Ack<T> = (result: AckResult<T>) => void;

/** Events the client sends. */
export interface ClientToServerEvents {
  "room:join": (
    input: JoinRoomInput,
    ack: Ack<{ room: RoomDto; presence: PresenceDto; receipts: ReadReceiptDto[] }>,
  ) => void;
  "room:leave": (input: JoinRoomInput, ack: Ack<null>) => void;
  "message:send": (input: SendMessageInput, ack: Ack<MessageDto>) => void;
  "message:history": (input: HistoryQuery, ack: Ack<HistoryPage>) => void;
  "typing:set": (input: TypingInput) => void;
  "read:mark": (input: MarkReadInput, ack: Ack<ReadReceiptDto>) => void;
}

/** Events the server pushes. */
export interface ServerToClientEvents {
  "message:new": (message: MessageDto) => void;
  "presence:update": (presence: PresenceDto) => void;
  "typing:update": (typing: TypingDto) => void;
  "read:update": (receipt: ReadReceiptDto) => void;
}

export function ok<T>(data: T): AckResult<T> {
  return { ok: true, data };
}

export function fail(error: string, fieldErrors?: Record<string, string>): AckResult<never> {
  return fieldErrors ? { ok: false, error, fieldErrors } : { ok: false, error };
}

/** Turn a zod error into a failed ack with the first message per field. */
export function validationFailure(error: z.ZodError): AckResult<never> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = issue.path.join(".") || "input";
    fieldErrors[field] ??= issue.message;
  }
  return fail("Invalid input", fieldErrors);
}
