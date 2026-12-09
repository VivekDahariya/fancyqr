import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { Client } from "@libsql/client";
import { migrate } from "drizzle-orm/libsql/migrator";
import { createDb, type Db } from "../../db/client.ts";
import { rateLimits } from "../../db/schema.ts";
import { checkLoginAllowed, checkSignupAllowed, checkViewAllowed, POLICY } from "./limits.ts";

let db: Db;
let client: Client;
let dir: string;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "fancyqr-limits-"));
  const made = await createDb(`file:${join(dir, "test.db")}`);
  db = made.db;
  client = made.client;
  await migrate(db, { migrationsFolder: "./drizzle" });
});

after(() => {
  client.close();
  rmSync(dir, { recursive: true, force: true });
});

test("limits: login is blocked per email across many IPs, and case/space variants share one counter", async () => {
  const limit = POLICY.loginEmail.limit;
  for (let i = 0; i < limit; i++) {
    const email = i % 2 === 0 ? "target@example.com" : "  Target@Example.COM ";
    const r = await checkLoginAllowed(db, { ip: `10.0.0.${i}`, email, nowSec: 10_000 });
    assert.deepEqual(r, { ok: true }, `attempt ${i + 1}`);
  }
  const over = await checkLoginAllowed(db, { ip: "10.0.1.1", email: "TARGET@example.com", nowSec: 10_000 });
  assert.equal(over.ok, false);
  if (!over.ok) assert.match(over.error, /^Too many attempts\. Try again in \d+ minutes?\.$/);
  // a different email from a fresh IP is unaffected
  assert.deepEqual(
    await checkLoginAllowed(db, { ip: "10.0.1.2", email: "other@example.com", nowSec: 10_000 }),
    { ok: true },
  );
});

test("limits: login is blocked per IP across many emails", async () => {
  const limit = POLICY.loginIp.limit;
  for (let i = 0; i < limit; i++) {
    const r = await checkLoginAllowed(db, { ip: "10.9.9.9", email: `u${i}@example.com`, nowSec: 20_000 });
    assert.deepEqual(r, { ok: true }, `attempt ${i + 1}`);
  }
  const over = await checkLoginAllowed(db, { ip: "10.9.9.9", email: "fresh@example.com", nowSec: 20_000 });
  assert.equal(over.ok, false);
  // another IP is unaffected
  assert.deepEqual(
    await checkLoginAllowed(db, { ip: "10.9.9.8", email: "fresh@example.com", nowSec: 20_000 }),
    { ok: true },
  );
});

test("limits: an invalid email creates no email counter (but the IP still counts)", async () => {
  const emailRows = async () =>
    (await db.select().from(rateLimits)).filter((r) => r.key.startsWith("login-email:")).length;
  const before = await emailRows();
  const bad: unknown[] = ["not-an-email", "", null, 123, undefined];
  for (let i = 0; i < bad.length; i++) {
    const r = await checkLoginAllowed(db, { ip: `3.3.3.${i}`, email: bad[i], nowSec: 15_000 });
    assert.deepEqual(r, { ok: true });
  }
  assert.equal(await emailRows(), before);
});

test("limits: signup is blocked per IP after the limit; other IPs are independent", async () => {
  for (let i = 0; i < POLICY.signupIp.limit; i++) {
    assert.deepEqual(await checkSignupAllowed(db, { ip: "4.4.4.4", nowSec: 25_000 }), { ok: true });
  }
  assert.equal((await checkSignupAllowed(db, { ip: "4.4.4.4", nowSec: 25_000 })).ok, false);
  assert.deepEqual(await checkSignupAllowed(db, { ip: "4.4.4.5", nowSec: 25_000 }), { ok: true });
});

test("limits: the retry message rounds up to whole minutes and uses the singular", async () => {
  for (let i = 0; i < POLICY.signupIp.limit; i++) {
    await checkSignupAllowed(db, { ip: "5.5.5.5", nowSec: 30_000 });
  }
  const early = await checkSignupAllowed(db, { ip: "5.5.5.5", nowSec: 30_001 });
  assert.ok(!early.ok && /Try again in 60 minutes\./.test(early.error), JSON.stringify(early));
  const late = await checkSignupAllowed(db, { ip: "5.5.5.5", nowSec: 30_000 + 3590 });
  assert.ok(!late.ok && /Try again in 1 minute\./.test(late.error), JSON.stringify(late));
});

test("limits: viewing is blocked per IP after the limit; other IPs are independent", async () => {
  for (let i = 0; i < POLICY.viewIp.limit; i++) {
    assert.deepEqual(await checkViewAllowed(db, { ip: "6.6.6.6", nowSec: 40_000 }), { ok: true });
  }
  assert.equal((await checkViewAllowed(db, { ip: "6.6.6.6", nowSec: 40_000 })).ok, false);
  assert.deepEqual(await checkViewAllowed(db, { ip: "6.6.6.7", nowSec: 40_000 }), { ok: true });
});
