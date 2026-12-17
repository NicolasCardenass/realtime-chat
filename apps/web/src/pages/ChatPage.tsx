import { Route, Routes, useLocation } from "react-router";
import { RoomView } from "../chat/RoomView";
import { Sidebar } from "../chat/Sidebar";
import { useRooms } from "../chat/useRooms";

export function ChatPage() {
  const { rooms, error, create } = useRooms();
  // Remount the room view per room so its state never leaks between rooms.
  const { pathname } = useLocation();
  return (
    <div className="flex h-full">
      <Sidebar rooms={rooms} error={error} onCreate={create} />
      <main className="flex min-w-0 flex-1 bg-white">
        <Routes>
          <Route path="rooms/:roomId" element={<RoomView key={pathname} />} />
          <Route
            path="*"
            element={
              <p className="m-auto text-sm text-slate-400">
                Pick a room on the left, or create one.
              </p>
            }
          />
        </Routes>
      </main>
    </div>
  );
}
