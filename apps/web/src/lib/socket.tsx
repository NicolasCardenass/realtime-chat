import type { AckResult, ClientToServerEvents, ServerToClientEvents } from "@chat/protocol";
import { createContext, use, useEffect, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { useAuth } from "../auth/AuthContext";

export type ChatSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
export type ConnectionStatus = "connecting" | "connected" | "disconnected";

type SocketState = { socket: ChatSocket | null; status: ConnectionStatus };

const SocketContext = createContext<SocketState>({ socket: null, status: "disconnected" });

/** One authenticated socket per signed-in session, shared by the whole app. */
export function SocketProvider({ children }: { children: React.ReactNode }) {
  const { token, logout } = useAuth();
  const [state, setState] = useState<SocketState>({ socket: null, status: "disconnected" });

  useEffect(() => {
    if (!token) return;
    const socket: ChatSocket = io({ auth: { token }, transports: ["websocket"] });
    const update = (status: ConnectionStatus) => setState({ socket, status });
    update("connecting");
    socket.on("connect", () => update("connected"));
    socket.on("disconnect", () => update("disconnected"));
    socket.on("connect_error", (error) => {
      // An expired or revoked token can't recover by retrying.
      if (error.message === "unauthorized") logout();
      else update("disconnected");
    });
    return () => {
      socket.disconnect();
      setState({ socket: null, status: "disconnected" });
    };
  }, [token, logout]);

  return <SocketContext value={state}>{children}</SocketContext>;
}

export const useSocket = () => use(SocketContext);

export class AckError extends Error {
  constructor(
    message: string,
    readonly fieldErrors: Record<string, string> = {},
  ) {
    super(message);
    this.name = "AckError";
  }
}

/** Emit a request and resolve with its data, or throw the server's error. */
export async function request<T>(promise: Promise<AckResult<T>>): Promise<T> {
  const result = await promise;
  if (!result.ok) throw new AckError(result.error, result.fieldErrors);
  return result.data;
}
