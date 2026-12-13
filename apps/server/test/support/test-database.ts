import pg from "pg";
import { createDatabase, createPool, runMigrations } from "../../src/database/client.js";

/** Admin connection used to create throwaway databases (see README). */
export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

export type TestDatabase = { url: string; drop: () => Promise<void> };

/** Create an empty, fully migrated database for one test file. */
export async function createTestDatabase(prefix: string): Promise<TestDatabase> {
  if (!TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is not set");
  const name = `chat_${prefix}_${process.pid}_${Date.now()}`;

  const admin = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${name}"`);

  const url = new URL(TEST_DATABASE_URL);
  url.pathname = `/${name}`;
  const pool = createPool(url.toString());
  await runMigrations(createDatabase(pool));
  await pool.end();

  return {
    url: url.toString(),
    drop: async () => {
      // pg's pool.end() can resolve while a connection is still closing. Give
      // connections a moment to go away so FORCE doesn't kill one mid-close
      // (which surfaces as an unhandled "terminating connection" error).
      for (let attempt = 0; attempt < 20; attempt++) {
        const { rows } = await admin.query<{ open: number }>(
          "SELECT count(*)::int AS open FROM pg_stat_activity WHERE datname = $1",
          [name],
        );
        if (rows[0]?.open === 0) break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      await admin.end();
    },
  };
}
