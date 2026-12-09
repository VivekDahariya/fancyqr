import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { users } from "../../db/schema.ts";
import { logIn, signUp } from "./accounts.ts";

let db: Db;
let cleanup: () => Promise<void>;

before(async () => {
  ({ db, cleanup } = await createTestDb());
});

after(async () => {
  await cleanup();
});

test("signUp creates a user with a normalized email and a hashed password", async () => {
  const r = await signUp(db, { email: " New@Example.COM ", password: "correct-horse-1" });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.user.email, "new@example.com");
  const rows = await db.select().from(users).where(eq(users.id, r.user.id));
  assert.equal(rows.length, 1);
  assert.ok(rows[0].passwordHash.startsWith("scrypt$"));
  assert.equal(rows[0].passwordHash.includes("correct-horse-1"), false);
});

test("signUp rejects a duplicate email, case-insensitively, leaving one row", async () => {
  assert.equal((await signUp(db, { email: "dup@example.com", password: "password-one" })).ok, true);
  const second = await signUp(db, { email: "DUP@example.com", password: "password-two" });
  assert.equal(second.ok, false);
  const rows = await db.select().from(users).where(eq(users.email, "dup@example.com"));
  assert.equal(rows.length, 1);
});

test("signUp with invalid input fails and creates no row", async () => {
  const before = (await db.select().from(users)).length;
  assert.equal((await signUp(db, { email: "not-an-email", password: "password-one" })).ok, false);
  assert.equal((await signUp(db, { email: "ok@example.com", password: "short" })).ok, false);
  assert.equal((await signUp(db, { email: undefined, password: undefined })).ok, false);
  assert.equal((await db.select().from(users)).length, before);
});

test("two simultaneous signups with the same email: exactly one wins, none throws", async () => {
  const [a, b] = await Promise.all([
    signUp(db, { email: "race@example.com", password: "password-one" }),
    signUp(db, { email: "race@example.com", password: "password-two" }),
  ]);
  assert.equal([a, b].filter((r) => r.ok).length, 1);
  const rows = await db.select().from(users).where(eq(users.email, "race@example.com"));
  assert.equal(rows.length, 1);
});

test("logIn succeeds with correct credentials, email case-insensitive, returns only { id, email }", async () => {
  const created = await signUp(db, { email: "login@example.com", password: "the-right-pass" });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const r = await logIn(db, { email: "  LOGIN@example.com ", password: "the-right-pass" });
  assert.deepEqual(r, { ok: true, user: { id: created.user.id, email: "login@example.com" } });
});

test("logIn: wrong password and unknown email give the identical error", async () => {
  await signUp(db, { email: "who@example.com", password: "the-right-pass" });
  const wrong = await logIn(db, { email: "who@example.com", password: "the-wrong-pass" });
  const unknown = await logIn(db, { email: "nobody@example.com", password: "the-right-pass" });
  assert.equal(wrong.ok, false);
  assert.equal(unknown.ok, false);
  if (!wrong.ok && !unknown.ok) assert.equal(wrong.error, unknown.error);
});

test("logIn with malformed input returns an error and never throws", async () => {
  const bad: Array<{ email: unknown; password: unknown }> = [
    { email: undefined, password: undefined },
    { email: "x@example.com", password: "" },
    { email: "x@example.com", password: "a".repeat(5000) },
    { email: "' OR 1=1 --", password: "whatever" },
    { email: {}, password: [] },
  ];
  for (const b of bad) {
    assert.equal((await logIn(db, b)).ok, false, JSON.stringify(b));
  }
});

test("a SQL-injection-style email cannot log in as another user", async () => {
  await signUp(db, { email: "victim@example.com", password: "victim-pass-1" });
  const r = await logIn(db, { email: "victim@example.com' --", password: "anything-here" });
  assert.equal(r.ok, false);
});
