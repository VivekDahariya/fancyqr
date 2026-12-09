import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { Client } from "@libsql/client";
import { migrate } from "drizzle-orm/libsql/migrator";
import { createDb, type Db } from "../db/client.ts";
import { rateLimits } from "../db/schema.ts";
import { hashToken } from "./auth/tokens.ts";
import { rateLimit } from "./ratelimit.ts";

let db: Db;
let client: Client;
let dir: string;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "fancyqr-ratelimit-"));
  const made = await createDb(`file:${join(dir, "test.db")}`);
  db = made.db;
  client = made.client;
  await migrate(db, { migrationsFolder: "./drizzle" });
});

after(() => {
  client.close();
  rmSync(dir, { recursive: true, force: true });
});

test("rateLimit: allows up to the limit, then blocks with a correct retry time", async () => {
  const base = { scope: "t-basic", identifier: "a", limit: 3, windowSec: 60 };
  assert.deepEqual(await rateLimit(db, { ...base, nowSec: 1000 }), { allowed: true });
  assert.deepEqual(await rateLimit(db, { ...base, nowSec: 1001 }), { allowed: true });
  assert.deepEqual(await rateLimit(db, { ...base, nowSec: 1002 }), { allowed: true });
  assert.deepEqual(await rateLimit(db, { ...base, nowSec: 1003 }), { allowed: false, retryAfterSec: 57 });
  assert.deepEqual(await rateLimit(db, { ...base, nowSec: 1030 }), { allowed: false, retryAfterSec: 30 });
});

test("rateLimit: a window expires exactly windowSec after it started and then restarts", async () => {
  const base = { scope: "t-reset", identifier: "a", limit: 1, windowSec: 60 };
  assert.deepEqual(await rateLimit(db, { ...base, nowSec: 2000 }), { allowed: true });
  assert.deepEqual(await rateLimit(db, { ...base, nowSec: 2001 }), { allowed: false, retryAfterSec: 59 });
  assert.deepEqual(await rateLimit(db, { ...base, nowSec: 2059 }), { allowed: false, retryAfterSec: 1 });
  assert.deepEqual(await rateLimit(db, { ...base, nowSec: 2060 }), { allowed: true });
  assert.deepEqual(await rateLimit(db, { ...base, nowSec: 2061 }), { allowed: false, retryAfterSec: 59 });
});

test("rateLimit: identifiers and scopes are counted independently", async () => {
  const opts = { limit: 1, windowSec: 60, nowSec: 3000 };
  assert.deepEqual(await rateLimit(db, { ...opts, scope: "t-ind", identifier: "a" }), { allowed: true });
  assert.equal((await rateLimit(db, { ...opts, scope: "t-ind", identifier: "a" })).allowed, false);
  assert.deepEqual(await rateLimit(db, { ...opts, scope: "t-ind", identifier: "b" }), { allowed: true });
  assert.deepEqual(await rateLimit(db, { ...opts, scope: "t-ind2", identifier: "a" }), { allowed: true });
});

test("rateLimit: stores only a hash of the identifier, never the raw value", async () => {
  const id = "victim@example.com";
  await rateLimit(db, { scope: "t-hash", identifier: id, limit: 5, windowSec: 60, nowSec: 4000 });
  const keys = (await db.select().from(rateLimits)).map((r) => r.key);
  assert.ok(keys.includes(`t-hash:${hashToken(id)}`));
  assert.ok(keys.every((k) => !k.includes("victim") && !k.includes("example.com")));
});

test("rateLimit: simultaneous callers cannot exceed the limit (30 at once, limit 10)", async () => {
  const results = await Promise.all(
    Array.from({ length: 30 }, () =>
      rateLimit(db, { scope: "t-stress", identifier: "same", limit: 10, windowSec: 60, nowSec: 5000 }),
    ),
  );
  const allowed = results.filter((r) => r.allowed).length;
  assert.equal(allowed, 10);
  assert.equal(results.length - allowed, 20);
  for (const r of results) {
    if (!r.allowed) assert.ok(r.retryAfterSec >= 1 && r.retryAfterSec <= 60);
  }
});

test("rateLimit: without nowSec it uses the database clock", async () => {
  await rateLimit(db, { scope: "t-clock", identifier: "a", limit: 5, windowSec: 60 });
  const row = (await db.select().from(rateLimits)).find((r) => r.key === `t-clock:${hashToken("a")}`);
  assert.ok(row, "row was stored");
  assert.ok(Math.abs(row.windowStart - Math.floor(Date.now() / 1000)) <= 5);
  assert.equal(row.count, 1);
});

test("rateLimit: invalid options throw instead of silently running unprotected", async () => {
  const ok = { scope: "t-bad", identifier: "a", limit: 1, windowSec: 60, nowSec: 6000 };
  const bad = [
    { scope: "Bad Scope" },
    { scope: "" },
    { identifier: "" },
    { limit: 0 },
    { limit: 1.5 },
    { windowSec: 0 },
    { windowSec: 86_401 },
    { nowSec: 1.5 },
  ];
  for (const override of bad) {
    await assert.rejects(rateLimit(db, { ...ok, ...override }), /rateLimit:/, JSON.stringify(override));
  }
});

test("rateLimit: old rows are pruned on the next call and live rows are kept", async () => {
  await db.insert(rateLimits).values([
    { key: "old-row", windowStart: 100, count: 5 },
    { key: "live-row", windowStart: 199_990, count: 1 },
  ]);
  await rateLimit(db, { scope: "t-prune", identifier: "x", limit: 5, windowSec: 60, nowSec: 200_000 });
  const keys = (await db.select().from(rateLimits)).map((r) => r.key);
  assert.ok(!keys.includes("old-row"));
  assert.ok(keys.includes("live-row"));
});
