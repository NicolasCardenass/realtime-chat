import type { ReadReceiptDto } from "@chat/protocol";

/**
 * Who has read up to each message: every reader appears once, under the
 * newest loaded message their receipt points to. The current user and each
 * message's author are left out (they obviously know about it).
 */
export function seenByMessage(
  messages: { id: string; author: { id: string } }[],
  receipts: Record<string, ReadReceiptDto>,
  meId: string,
): Map<string, string[]> {
  const index = new Map(messages.map((message, position) => [message.id, position]));
  const result = new Map<string, string[]>();
  for (const receipt of Object.values(receipts)) {
    if (receipt.userId === meId) continue;
    const position = index.get(receipt.messageId);
    if (position === undefined) continue; // points at an older page that isn't loaded
    const message = messages[position]!;
    if (message.author.id === receipt.userId) continue;
    result.set(message.id, [...(result.get(message.id) ?? []), receipt.userId]);
  }
  return result;
}
