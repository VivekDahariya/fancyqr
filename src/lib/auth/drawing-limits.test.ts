import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { POLICY, checkDrawingCheckAllowed } from "./limits.ts";

let db: Db;
let cleanup: () => Promise<void>;

before(async () => {
  ({ db, cleanup } = await createTestDb());
});

after(async () => {
  await cleanup();
});

const NOW = 1_800_000_000;

test("drawing-check limit: a user gets exactly the allowed number of checks per window", async () => {
  const { limit, windowSec } = POLICY.drawingCheck;
  for (let i = 0; i < limit; i++) {
    assert.deepEqual(await checkDrawingCheckAllowed(db, { userId: "user-a", nowSec: NOW }), { ok: true }, `check ${i + 1}`);
  }
  const blocked = await checkDrawingCheckAllowed(db, { userId: "user-a", nowSec: NOW });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.match(blocked.error, /^Too many attempts\. Try again in \d+ minutes?\.$/);

  // the window passing frees the user again
  assert.deepEqual(await checkDrawingCheckAllowed(db, { userId: "user-a", nowSec: NOW + windowSec + 1 }), { ok: true });
});

test("drawing-check limit: each user has their own counter", async () => {
  const { limit } = POLICY.drawingCheck;
  for (let i = 0; i < limit + 5; i++) await checkDrawingCheckAllowed(db, { userId: "user-b", nowSec: NOW });
  assert.equal((await checkDrawingCheckAllowed(db, { userId: "user-b", nowSec: NOW })).ok, false);
  assert.deepEqual(await checkDrawingCheckAllowed(db, { userId: "user-c", nowSec: NOW }), { ok: true });
});
