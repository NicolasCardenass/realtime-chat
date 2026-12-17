const time = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
});

export function formatTime(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay ? time.format(date) : `${day.format(date)}, ${time.format(date)}`;
}

/** Group consecutive messages by the same author within 5 minutes. */
export function startsGroup(
  previous: { author: { id: string }; createdAt: string } | undefined,
  current: { author: { id: string }; createdAt: string },
): boolean {
  if (!previous || previous.author.id !== current.author.id) return true;
  return (
    new Date(current.createdAt).getTime() - new Date(previous.createdAt).getTime() > 5 * 60_000
  );
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
