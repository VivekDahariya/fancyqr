import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { users } from "../../db/schema.ts";
import { newId } from "../auth/tokens.ts";
import { buildTemplate } from "../deck/templates.ts";
import { createDeckSurprise } from "../surprises/deck-service.ts";
import { MEDIA_LIMITS } from "./config.ts";
import { registerMedia } from "./service.ts";
import { getStorageUsage } from "./usage-query.ts";

let db: Db;
let cleanup: () => Promise<void>;
let alice: string;
let bob: string;

before(async () => {
  ({ db, cleanup } = await createTestDb());
  alice = newId();
  bob = newId();
  await db.insert(users).values([
    { id: alice, email: "a@example.com", passwordHash: "x" },
    { id: bob, email: "b@example.com", passwordHash: "x" },
  ]);
});
after(async () => cleanup());

let n = 0;
async function upload(owner: string, bytes: number, kind: "image" | "video" = "image"): Promise<string> {
  const id = `${String(++n).padStart(8, "0")}-cccc-4ccc-8ccc-cccccccccccc`;
  const r = await registerMedia(db, owner, { id, mime: kind === "image" ? "image/png" : "video/mp4", bytes, storageKey: `u-${n}.${kind === "image" ? "png" : "mp4"}` });
  assert.ok(r.ok);
  return id;
}

test("usage: an account with nothing uploaded uses nothing, out of the full allowance", async () => {
  assert.deepEqual(await getStorageUsage(db, alice), { used: 0, unused: 0, cap: MEDIA_LIMITS.accountBytes });
});

test("usage: uploads count as used, and as unused until a saved surprise takes them", async () => {
  const pic = await upload(alice, 1000);
  await upload(alice, 5000, "video");
  assert.deepEqual(await getStorageUsage(db, alice), { used: 6000, unused: 6000, cap: MEDIA_LIMITS.accountBytes });
  const deck = buildTemplate("blank")!;
  deck.slides[0].elements.push({ id: "p", type: "image", mediaId: pic, x: 0.1, y: 0.1, w: 0.3, h: 0.3, rotation: 0 });
  const s = await createDeckSurprise(db, alice, { title: "t", maxScans: 5, maxScansPerDevice: 2, maxViewers: 2, allowDownload: false, deckJson: JSON.stringify(deck) });
  assert.ok(s.ok);
  assert.deepEqual(await getStorageUsage(db, alice), { used: 6000, unused: 5000, cap: MEDIA_LIMITS.accountBytes }, "the claimed picture is no longer unused");
});

test("usage: only the account asked about is counted", async () => {
  await upload(bob, 123);
  const a = await getStorageUsage(db, alice);
  const b = await getStorageUsage(db, bob);
  assert.equal(b.used, 123);
  assert.equal(b.unused, 123);
  assert.equal(a.used, 6000);
  assert.deepEqual(await getStorageUsage(db, newId()), { used: 0, unused: 0, cap: MEDIA_LIMITS.accountBytes });
});

test("usage: it agrees with the allowance the upload check uses", async () => {
  const { ownerMediaBytes } = await import("./service.ts");
  assert.equal((await getStorageUsage(db, alice)).used, await ownerMediaBytes(db, alice));
  assert.equal((await getStorageUsage(db, alice)).cap, MEDIA_LIMITS.accountBytes);
});
