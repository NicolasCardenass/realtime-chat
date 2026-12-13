/** Apply pending migrations: `node dist/database/migrate.js` (uses DATABASE_URL). */
import { loadConfig } from "../config.js";
import { createDatabase, createPool, runMigrations } from "./client.js";

const config = loadConfig();
const pool = createPool(config.DATABASE_URL);
try {
  await runMigrations(createDatabase(pool));
  console.log("Migrations applied.");
} finally {
  await pool.end();
}
