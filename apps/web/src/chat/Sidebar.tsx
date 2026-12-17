import { roomNameSchema, type RoomDto } from "@chat/protocol";
import { useState } from "react";
import { NavLink, useNavigate } from "react-router";
import { useAuth } from "../auth/AuthContext";
import { useSocket } from "../lib/socket";

type Props = {
  rooms: RoomDto[] | null;
  error?: string;
  onCreate: (name: string) => Promise<RoomDto>;
};

export function Sidebar({ rooms, error, onCreate }: Props) {
  const { user, logout } = useAuth();
  const { status } = useSocket();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [createError, setCreateError] = useState<string>();

  async function create(event: React.FormEvent) {
    event.preventDefault();
    const parsed = roomNameSchema.safeParse(name);
    if (!parsed.success) return setCreateError(parsed.error.issues[0]?.message);
    try {
      const room = await onCreate(parsed.data);
      setName("");
      setCreateError(undefined);
      navigate(`/rooms/${room.id}`);
    } catch (caught) {
      setCreateError(caught instanceof Error ? caught.message : "Couldn't create the room");
    }
  }

  return (
    <aside className="flex w-72 shrink-0 flex-col border-r border-slate-200 bg-slate-900 text-slate-100">
      <div className="flex items-center justify-between px-4 py-4">
        <span className="font-semibold">Realtime Chat</span>
        <span
          className="flex items-center gap-1.5 text-xs text-slate-400"
          title={status === "connected" ? "Connected" : "Reconnecting…"}
        >
          <span
            className={`size-2 rounded-full ${status === "connected" ? "bg-emerald-400" : "bg-amber-400"}`}
          />
          {status === "connected" ? "Online" : "Reconnecting…"}
        </span>
      </div>

      <nav aria-label="Rooms" className="flex-1 overflow-y-auto px-2">
        <p className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Rooms
        </p>
        {error && <p className="px-2 text-sm text-red-300">{error}</p>}
        {rooms === null && !error && <p className="px-2 text-sm text-slate-400">Loading…</p>}
        {rooms?.length === 0 && (
          <p className="px-2 text-sm text-slate-400">No rooms yet. Create the first one!</p>
        )}
        <ul className="space-y-0.5">
          {rooms?.map((room) => (
            <li key={room.id}>
              <NavLink
                to={`/rooms/${room.id}`}
                className={({ isActive }) =>
                  `flex items-center justify-between rounded-md px-2 py-1.5 text-sm ${
                    isActive ? "bg-slate-700 text-white" : "text-slate-300 hover:bg-slate-800"
                  }`
                }
              >
                <span className="truncate"># {room.name}</span>
                {room.unreadCount > 0 && (
                  <span className="rounded-full bg-indigo-500 px-1.5 text-xs font-semibold text-white">
                    {room.unreadCount > 99 ? "99+" : room.unreadCount}
                    <span className="sr-only"> unread</span>
                  </span>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <form onSubmit={create} className="border-t border-slate-800 p-3" noValidate>
        <label htmlFor="new-room" className="sr-only">
          New room name
        </label>
        <div className="flex gap-2">
          <input
            id="new-room"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="New room"
            className="min-w-0 flex-1 rounded-md bg-slate-800 px-2 py-1.5 text-sm text-white placeholder:text-slate-500 focus:outline-2 focus:outline-indigo-500"
          />
          <button
            type="submit"
            className="rounded-md bg-indigo-600 px-3 text-sm font-semibold hover:bg-indigo-500"
          >
            Add
          </button>
        </div>
        {createError && <p className="mt-1 text-xs text-red-300">{createError}</p>}
      </form>

      <div className="flex items-center justify-between border-t border-slate-800 px-4 py-3 text-sm">
        <span className="truncate text-slate-300">{user?.name}</span>
        <button type="button" onClick={logout} className="text-slate-400 hover:text-white">
          Sign out
        </button>
      </div>
    </aside>
  );
}
