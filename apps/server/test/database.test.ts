import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, createPool, type Database } from "../src/database/client.js";
import { messages, roomMembers, rooms, users } from "../src/database/schema.js";
import {
  createTestDatabase,
  TEST_DATABASE_URL,
  type TestDatabase,
} from "./support/test-database.js";

describe.skipIf(!TEST_DATABASE_URL)("database schema", () => {
  let testDb: TestDatabase;
  let pool: ReturnType<typeof createPool>;
  let db: Database;

  beforeAll(async () => {
    testDb = await createTestDatabase("schema");
    pool = createPool(testDb.url);
    db = createDatabase(pool);
  });

  afterAll(async () => {
    await pool?.end();
    await testDb?.drop();
  });

  async function createUser(email: string) {
    const [user] = await db
      .insert(users)
      .values({ email, name: email.split("@")[0]!, passwordHash: "hash" })
      .returning();
    return user!;
  }

  it("treats emails case-insensitively", async () => {
    await createUser("ana@chat.test");
    await expect(createUser("ANA@chat.test")).rejects.toMatchObject({
      cause: { code: "23505", constraint: "users_email_key" },
    });
  });

  it("orders messages by insertion sequence and deduplicates client ids", async () => {
    const author = await createUser("bruno@chat.test");
    const [room] = await db
      .insert(rooms)
      .values({ name: "general", createdBy: author.id })
      .returning();
    const clientId = randomUUID();

    for (const body of ["first", "second", "third"]) {
      await db.insert(messages).values({
        roomId: room!.id,
        authorId: author.id,
        body,
        clientId: body === "first" ? clientId : randomUUID(),
      });
    }
    const ordered = await db
      .select({ body: messages.body, seq: messages.seq })
      .from(messages)
      .where(eq(messages.roomId, room!.id))
      .orderBy(asc(messages.seq));
    expect(ordered.map((m) => m.body)).toEqual(["first", "second", "third"]);
    expect(ordered[0]!.seq).toBeLessThan(ordered[1]!.seq);

    // The same author retrying with the same client id is rejected by the unique index.
    await expect(
      db
        .insert(messages)
        .values({ roomId: room!.id, authorId: author.id, body: "retry", clientId }),
    ).rejects.toMatchObject({ cause: { constraint: "messages_author_client_key" } });
  });

  it("cascades room deletion to members and messages", async () => {
    const owner = await createUser("carla@chat.test");
    const [room] = await db.insert(rooms).values({ name: "temp", createdBy: owner.id }).returning();
    const [message] = await db
      .insert(messages)
      .values({ roomId: room!.id, authorId: owner.id, body: "hi", clientId: randomUUID() })
      .returning();
    await db
      .insert(roomMembers)
      .values({ roomId: room!.id, userId: owner.id, lastReadMessageId: message!.id });

    await db.delete(rooms).where(eq(rooms.id, room!.id));
    expect(await db.select().from(roomMembers).where(eq(roomMembers.roomId, room!.id))).toEqual([]);
    expect(await db.select().from(messages).where(eq(messages.roomId, room!.id))).toEqual([]);
  });
});
