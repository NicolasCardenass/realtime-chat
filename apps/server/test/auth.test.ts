import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../src/auth/password.js";
import { TokenService } from "../src/auth/tokens.js";
import {
  createTestDatabase,
  TEST_DATABASE_URL,
  type TestDatabase,
} from "./support/test-database.js";
import { startTestApp, type TestApp } from "./support/test-app.js";

describe("passwords", () => {
  it("hashes with a random salt and verifies", async () => {
    const [first, second] = await Promise.all([hashPassword("s3cret!"), hashPassword("s3cret!")]);
    expect(first).not.toBe(second);
    expect(first).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(await verifyPassword("s3cret!", first)).toBe(true);
    expect(await verifyPassword("wrong", first)).toBe(false);
    expect(await verifyPassword("s3cret!", "md5$abc")).toBe(false);
  });
});

describe("tokens", () => {
  it("round-trips claims and rejects tampered or expired tokens", async () => {
    const tokens = new TokenService("a".repeat(32), 60);
    const { token } = await tokens.sign({ userId: "u1", name: "Ana" });
    expect(await tokens.verify(token)).toEqual({ userId: "u1", name: "Ana" });
    expect(await new TokenService("b".repeat(32), 60).verify(token)).toBeNull();

    const expired = await new TokenService("a".repeat(32), -10).sign({ userId: "u1", name: "Ana" });
    expect(await tokens.verify(expired.token)).toBeNull();
  });
});

describe.skipIf(!TEST_DATABASE_URL)("auth API", () => {
  let database: TestDatabase;
  let server: TestApp;
  const post = (path: string, body: unknown) =>
    fetch(`${server.url}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  beforeAll(async () => {
    database = await createTestDatabase("auth");
    server = await startTestApp(database.url);
  });

  afterAll(async () => {
    await server?.app.close();
    await database?.drop();
  });

  it("registers, logs in and returns the current user", async () => {
    const registered = await post("/api/auth/register", {
      name: "Ana Souza",
      email: "Ana@Chat.test",
      password: "correct horse battery",
    });
    expect(registered.status).toBe(201);
    const auth = (await registered.json()) as { token: string; user: { id: string; name: string } };
    expect(auth.user.name).toBe("Ana Souza");

    const login = await post("/api/auth/login", {
      email: "ana@chat.TEST",
      password: "correct horse battery",
    });
    expect(login.status).toBe(200);

    const me = await fetch(`${server.url}/api/auth/me`, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    expect(await me.json()).toEqual(auth.user);
  });

  it("rejects duplicate emails, bad credentials and invalid input", async () => {
    const body = { name: "Bruno", email: "bruno@chat.test", password: "correct horse battery" };
    expect((await post("/api/auth/register", body)).status).toBe(201);

    const duplicate = await post("/api/auth/register", { ...body, email: "BRUNO@chat.test" });
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({ fieldErrors: { email: "Already registered" } });

    const wrongPassword = await post("/api/auth/login", { email: body.email, password: "nope" });
    const unknownUser = await post("/api/auth/login", {
      email: "ghost@chat.test",
      password: "nope",
    });
    expect([wrongPassword.status, unknownUser.status]).toEqual([401, 401]);
    expect(await wrongPassword.json()).toEqual(await unknownUser.json());

    const invalid = await post("/api/auth/register", { name: "B", email: "x", password: "1" });
    expect(invalid.status).toBe(400);
    expect(Object.keys(((await invalid.json()) as { fieldErrors: object }).fieldErrors)).toEqual([
      "name",
      "email",
      "password",
    ]);
  });

  it("requires a valid token for /me", async () => {
    expect((await fetch(`${server.url}/api/auth/me`)).status).toBe(401);
    const forged = await fetch(`${server.url}/api/auth/me`, {
      headers: { Authorization: "Bearer x.y.z" },
    });
    expect(forged.status).toBe(401);
  });
});
