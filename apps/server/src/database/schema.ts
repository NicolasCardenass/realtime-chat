import { sql } from "drizzle-orm";
import {
  bigint,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

export const users = pgTable(
  "users",
  {
    id: uuid().primaryKey().defaultRandom(),
    email: text().notNull(),
    name: text().notNull(),
    passwordHash: text().notNull(),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("users_email_key").on(sql`lower(${table.email})`)],
);

export const rooms = pgTable("rooms", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
  createdBy: uuid()
    .notNull()
    .references(() => users.id),
  createdAt: createdAt(),
});

export const messages = pgTable(
  "messages",
  {
    id: uuid().primaryKey().defaultRandom(),
    /**
     * Insertion order. UUIDs and timestamps can tie or arrive out of order across
     * servers, so history is ordered and paginated by this sequence instead.
     */
    seq: bigint({ mode: "number" }).generatedAlwaysAsIdentity().notNull(),
    roomId: uuid()
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    authorId: uuid()
      .notNull()
      .references(() => users.id),
    body: text().notNull(),
    /** Client-generated id: a retried send finds the existing row instead of duplicating it. */
    clientId: uuid().notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("messages_author_client_key").on(table.authorId, table.clientId),
    index("messages_room_seq_idx").on(table.roomId, table.seq.desc()),
  ],
);

export const roomMembers = pgTable(
  "room_members",
  {
    roomId: uuid()
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    joinedAt: createdAt(),
    /** Newest message this member has read (read receipts). */
    lastReadMessageId: uuid().references((): AnyPgColumn => messages.id, { onDelete: "set null" }),
    lastReadAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.roomId, table.userId] }),
    index("room_members_user_idx").on(table.userId),
  ],
);
