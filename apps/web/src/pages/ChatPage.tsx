import { matchPath, Route, Routes, useLocation } from "react-router";
import { RoomView } from "../chat/RoomView";
import { Sidebar } from "../chat/Sidebar";
import { useRooms } from "../chat/useRooms";
import { outboxFor } from "../chat/outbox";
import { sendWith } from "../chat/useRoom";
import { useEffect } from "react";
import { useAuth } from "../auth/AuthContext";
import { useSocket } from "../lib/socket";

export function ChatPage() {
  const { rooms, error, create, refresh } = useRooms();
  // Remount the room view per room so its state never leaks between rooms.
  const { pathname } = useLocation();
  const activeId = matchPath("/rooms/:roomId", pathname)?.params.roomId;
  const listed = rooms?.find((room) => room.id === activeId);
  const { socket, status } = useSocket();
  const { user } = useAuth();

  // Back online: deliver everything queued while offline (in every room).
  useEffect(() => {
    if (socket && status === "connected" && user) void outboxFor(user.id).flush(sendWith(socket));
  }, [socket, status, user]);

  // Keep unread badges current: new messages elsewhere, or this user reading on another tab.
  useEffect(() => {
    if (!socket) return;
    const onMessage = (message: { roomId: string }) => {
      if (message.roomId !== activeId) void refresh();
    };
    const onRead = (receipt: { userId: string }) => {
      if (receipt.userId === user?.id) void refresh();
    };
    socket.on("message:new", onMessage);
    socket.on("read:update", onRead);
    return () => {
      socket.off("message:new", onMessage);
      socket.off("read:update", onRead);
    };
  }, [socket, activeId, refresh, user?.id]);
  return (
    <div className="flex h-full">
      <Sidebar rooms={rooms} error={error} onCreate={create} />
      <main className="flex min-w-0 flex-1 bg-white">
        <Routes>
          <Route
            path="rooms/:roomId"
            element={<RoomView key={pathname} listed={listed} onRoomChanged={refresh} />}
          />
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
