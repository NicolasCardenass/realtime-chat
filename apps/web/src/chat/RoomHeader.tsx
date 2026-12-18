import type { RoomDto, UserDto } from "@chat/protocol";
import { initials } from "../lib/format";

const MAX_AVATARS = 5;

export function RoomHeader({ room, online }: { room: RoomDto; online: UserDto[] }) {
  const shown = online.slice(0, MAX_AVATARS);
  return (
    <header className="flex items-center justify-between border-b border-slate-200 px-6 py-3">
      <div>
        <h1 className="font-semibold text-slate-900"># {room.name}</h1>
        <p className="text-xs text-slate-500">
          {room.memberCount} {room.memberCount === 1 ? "member" : "members"} · {online.length}{" "}
          online
        </p>
      </div>
      <ul className="flex -space-x-2" aria-label="Online now">
        {shown.map((user) => (
          <li key={user.id} title={user.name} className="relative">
            <span className="grid size-8 place-items-center rounded-full border-2 border-white bg-slate-500 text-xs font-semibold text-white">
              {initials(user.name)}
            </span>
            <span className="absolute right-0 bottom-0 size-2.5 rounded-full border-2 border-white bg-emerald-500" />
            <span className="sr-only">{user.name}</span>
          </li>
        ))}
        {online.length > MAX_AVATARS && (
          <li className="grid size-8 place-items-center rounded-full border-2 border-white bg-slate-200 text-xs text-slate-600">
            +{online.length - MAX_AVATARS}
          </li>
        )}
      </ul>
    </header>
  );
}
