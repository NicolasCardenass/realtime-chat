import type { RoomDto } from "@chat/protocol";
import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";

/** The room list, with create and a manual refresh. */
export function useRooms() {
  const [rooms, setRooms] = useState<RoomDto[] | null>(null);
  const [error, setError] = useState<string>();

  const refresh = useCallback(async () => {
    try {
      setRooms(await api<RoomDto[]>("/api/rooms"));
      setError(undefined);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't load rooms");
    }
  }, []);

  useEffect(() => {
    let active = true;
    api<RoomDto[]>("/api/rooms")
      .then((list) => active && setRooms(list))
      .catch(
        (caught: unknown) =>
          active && setError(caught instanceof Error ? caught.message : "Couldn't load rooms"),
      );
    return () => {
      active = false;
    };
  }, []);

  const create = useCallback(async (name: string) => {
    const room = await api<RoomDto>("/api/rooms", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    setRooms((current) => [...(current ?? []), room].sort((a, b) => a.name.localeCompare(b.name)));
    return room;
  }, []);

  return { rooms, error, refresh, create };
}
