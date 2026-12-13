import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/libsql/migrator";
import { createDb, isRemoteUrl, type Db } from "./client.ts";
import { sessions, surprises, users, viewers } from "./schema.ts";
import { newId, newShareToken } from "../lib/auth/tokens.ts";

let dir: string;
let db: Db;
let close: () => void;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "fancyqr-db-"));
  const created = await createDb(`file:${join(dir, "test.db")}`);
  db = created.db;
  close = () => created.client.close();
  await migrate(db, { migrationsFolder: "./drizzle" });
});

after(async () => {
  close();
  await rm(dir, { recursive: true, force: true });
});

function errorMatches(err: unknown, re: RegExp): boolean {
  let e: unknown = err;
  for (let i = 0; i < 6 && e; i++) {
    const msg = e instanceof Error ? e.message : String(e);
    if (re.test(msg)) return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

async function makeUser(email: string): Promise<string> {
  const id = newId();
  await db.insert(users).values({ id, email, passwordHash: "x" });
  return id;
}

async function makeSurprise(ownerId: string, shareToken = newShareToken()): Promise<string> {
  const id = newId();
  await db.insert(surprises).values({
    id,
    ownerId,
    title: "t",
    shareToken,
    maxScans: 3,
    maxViewers: 2,
  });
  return id;
}

test("migration applies on a fresh database and tables are queryable", async () => {
  assert.deepEqual(await db.select().from(users), []);
  assert.deepEqual(await db.select().from(sessions), []);
  assert.deepEqual(await db.select().from(surprises), []);
  assert.deepEqual(await db.select().from(viewers), []);
});

test("foreign key: a surprise with a non-existent owner is rejected", async () => {
  await assert.rejects(makeSurprise(newId()), (err) => errorMatches(err, /FOREIGN KEY/i));
});

test("cascade: deleting a user removes their sessions, surprises and viewers", async () => {
  const uid = await makeUser("cascade@example.com");
  await db.insert(sessions).values({
    tokenHash: newId(),
    userId: uid,
    expiresAt: new Date(Date.now() + 60_000),
  });
  const sp = await makeSurprise(uid);
  await db.insert(viewers).values({ surpriseId: sp, viewerHash: "v1" });

  assert.equal((await db.select().from(sessions).where(eq(sessions.userId, uid))).length, 1);
  assert.equal((await db.select().from(surprises).where(eq(surprises.id, sp))).length, 1);
  assert.equal((await db.select().from(viewers).where(eq(viewers.surpriseId, sp))).length, 1);

  await db.delete(users).where(eq(users.id, uid));

  assert.equal((await db.select().from(sessions).where(eq(sessions.userId, uid))).length, 0);
  assert.equal((await db.select().from(surprises).where(eq(surprises.id, sp))).length, 0);
  assert.equal((await db.select().from(viewers).where(eq(viewers.surpriseId, sp))).length, 0);
});

test("unique: duplicate email is rejected", async () => {
  await makeUser("dup@example.com");
  await assert.rejects(makeUser("dup@example.com"), (err) => errorMatches(err, /UNIQUE/i));
});

test("unique: duplicate share token is rejected", async () => {
  const uid = await makeUser("tok@example.com");
  const token = newShareToken();
  await makeSurprise(uid, token);
  await assert.rejects(makeSurprise(uid, token), (err) => errorMatches(err, /UNIQUE/i));
});

test("viewers: the same (surprise, viewer) pair cannot be inserted twice", async () => {
  const uid = await makeUser("viewer@example.com");
  const sp = await makeSurprise(uid);
  await db.insert(viewers).values({ surpriseId: sp, viewerHash: "same" });
  await assert.rejects(
    db.insert(viewers).values({ surpriseId: sp, viewerHash: "same" }),
    (err) => errorMatches(err, /UNIQUE|PRIMARY KEY/i),
  );
});

test("foreign keys are enforced inside a transaction", async () => {
  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.insert(surprises).values({
        id: newId(),
        ownerId: newId(),
        title: "t",
        shareToken: newShareToken(),
        maxScans: 1,
        maxViewers: 1,
      });
    }),
    (err) => errorMatches(err, /FOREIGN KEY/i),
  );
});

test("foreign keys are still enforced AFTER a transaction has run", async () => {
  await db.transaction(async (tx) => {
    await tx.insert(users).values({ id: newId(), email: "tx@example.com", passwordHash: "x" });
  });
  await assert.rejects(makeSurprise(newId()), (err) => errorMatches(err, /FOREIGN KEY/i));
});

test("a network address is told apart from a local file", () => {
  assert.equal(isRemoteUrl("libsql://fancyqr-example.turso.io"), true);
  assert.equal(isRemoteUrl("https://example.turso.io"), true);
  assert.equal(isRemoteUrl("http://127.0.0.1:8080"), true);
  assert.equal(isRemoteUrl("wss://example.turso.io"), true);
  assert.equal(isRemoteUrl("file:./data/fancyqr.db"), false);
  assert.equal(isRemoteUrl(":memory:"), false);
});

test("setting up a network database makes no network call (nothing to cut off during a page prefetch)", async () => {
  // Nothing listens on this port. Setup used to send "PRAGMA foreign_keys = ON" here and fail with a refused connection.
  const created = await createDb("http://127.0.0.1:9");
  try {
    assert.ok(created.db);
  } finally {
    created.client.close();
  }
});
