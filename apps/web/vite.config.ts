import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// In development the API and WebSocket are proxied, so the browser talks to one origin.
const server = process.env.CHAT_SERVER_URL ?? "http://localhost:4000";
const proxy = {
  "/api": server,
  "/socket.io": { target: server, ws: true },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, proxy },
  // `vite preview` (used by the end-to-end tests) proxies the same way.
  preview: { proxy },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
