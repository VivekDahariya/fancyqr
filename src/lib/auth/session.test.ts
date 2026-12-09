import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { sessions, users } from "../../db/schema.ts";
import { hashToken, newId } from "./tokens.ts";
import {
  SESSION_TTL_MS,
  createSession,
  deleteSession,
  getSessionUser,
} from "./session.ts";

let db: Db;
let cleanup: () => Promise<void>;

before(async () => {
  ({ db, cleanup } = await createTestDb());
});

after(async () => {
  await cleanup();
});

async function makeUser(email: string): Promise<string> {
  const id = newId();
  await db.insert(users).values({ id, email, passwordHash: "x" });
  return id;
}

test("a valid session resolves to exactly { id, email } (no password hash)", async () => {
  const uid = await makeUser("a@example.com");
  const { token } = await createSession(db, uid);
  assert.deepEqual(await getSessionUser(db, token), { id: uid, email: "a@example.com" });
});

test("a well-formed but unknown token resolves to null", async () => {
  assert.equal(await getSessionUser(db, "A".repeat(43)), null);
});

test("malformed tokens resolve to null and never throw", async () => {
  const bad: unknown[] = [undefined, null, 123, "", "x", "a".repeat(43) + "\n", "' OR 1=1 --"];
  for (const b of bad) {
    assert.equal(await getSessionUser(db, b), null, JSON.stringify(b));
  }
});

test("an expired session resolves to null", async () => {
  const uid = await makeUser("expired@example.com");
  const { token } = await createSession(
    db,
    uid,
    new Date(Date.now() - SESSION_TTL_MS - 5000),
  );
  assert.equal(await getSessionUser(db, token), null);
});

test("deleteSession invalidates only that session", async () => {
  const uid = await makeUser("del@example.com");
  const s1 = await createSession(db, uid);
  const s2 = await createSession(db, uid);
  await deleteSession(db, s1.token);
  assert.equal(await getSessionUser(db, s1.token), null);
  assert.deepEqual(await getSessionUser(db, s2.token), { id: uid, email: "del@example.com" });
});

test("the database stores only the hash, never the raw token", async () => {
  const uid = await makeUser("hash@example.com");
  const { token } = await createSession(db, uid);
  const byHash = await db.select().from(sessions).where(eq(sessions.tokenHash, hashToken(token)));
  const byRaw = await db.select().from(sessions).where(eq(sessions.tokenHash, token));
  assert.equal(byHash.length, 1);
  assert.equal(byRaw.length, 0);
});

test("each session resolves to its own user, never another", async () => {
  const u1 = await makeUser("u1@example.com");
  const u2 = await makeUser("u2@example.com");
  const s1 = await createSession(db, u1);
  const s2 = await createSession(db, u2);
  assert.equal((await getSessionUser(db, s1.token))?.id, u1);
  assert.equal((await getSessionUser(db, s2.token))?.id, u2);
});

test("deleting a user invalidates their sessions", async () => {
  const uid = await makeUser("gone@example.com");
  const { token } = await createSession(db, uid);
  assert.notEqual(await getSessionUser(db, token), null);
  await db.delete(users).where(eq(users.id, uid));
  assert.equal(await getSessionUser(db, token), null);
});

test("an explicit `now` overrides the database clock", async () => {
  const uid = await makeUser("clock@example.com");
  const { token } = await createSession(db, uid);
  assert.notEqual(await getSessionUser(db, token), null);
  const farFuture = new Date(Date.now() + SESSION_TTL_MS + 60_000);
  assert.equal(await getSessionUser(db, token, farFuture), null);
});
