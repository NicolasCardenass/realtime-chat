import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run the real server (against E2E_DATABASE_URL, migrated on
 * start) and the built client, then drive two browsers as two different users.
 */
const databaseUrl = process.env.E2E_DATABASE_URL ?? "postgres://chat:chat@localhost:5432/chat_e2e";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:4173",
    trace: "retain-on-failure",
    // Use a preinstalled Chromium when provided (e.g. CHROMIUM_PATH=/usr/bin/chromium).
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "node dist/database/migrate.js && node dist/main.js",
      cwd: "../server",
      url: "http://localhost:4100/api/health",
      env: {
        DATABASE_URL: databaseUrl,
        PORT: "4100",
        LOG_LEVEL: "warn",
        MESSAGE_RATE_LIMIT: "200",
      },
      reuseExistingServer: !process.env.CI,
    },
    {
      command: "vite preview --port 4173 --strictPort",
      url: "http://localhost:4173",
      env: { CHAT_SERVER_URL: "http://localhost:4100" },
      reuseExistingServer: !process.env.CI,
    },
  ],
});
