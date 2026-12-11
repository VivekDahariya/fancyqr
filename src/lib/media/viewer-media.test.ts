import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { media, surprises, users } from "../../db/schema.ts";
import { newId } from "../auth/tokens.ts";
import { buildTemplate } from "../deck/templates.ts";
import { createDeckSurprise } from "../surprises/deck-service.ts";
import { revokeOwnedSurprise } from "../surprises/service.ts";
import { registerMedia } from "./service.ts";
import { getViewableMedia } from "./viewer-media.ts";

let db: Db;
let cleanup: () => Promise<void>;
let owner: string;

before(async () => {
  ({ db, cleanup } = await createTestDb());
  owner = newId();
  await db.insert(users).values({ id: owner, email: "o@example.com", passwordHash: "x" });
});
after(async () => cleanup());

let n = 0;
async function picture(): Promise<string> {
  const id = `${String(++n).padStart(8, "0")}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`;
  const r = await registerMedia(db, owner, { id, mime: "image/jpeg", bytes: 1000, storageKey: `k-${n}.jpg` });
  assert.ok(r.ok);
  return id;
}
async function surpriseWith(mediaId: string): Promise<string> {
  const deck = buildTemplate("blank")!;
  deck.slides[0].elements.push({ id: "pic", type: "image", mediaId, x: 0.1, y: 0.1, w: 0.3, h: 0.3, rotation: 0 });
  const r = await createDeckSurprise(db, owner, { title: "t", maxScans: 5, maxScansPerDevice: 2, maxViewers: 2, allowDownload: false, deckJson: JSON.stringify(deck) });
  assert.ok(r.ok);
  return r.ok ? r.value.id : "";
}

test("viewer media: a file of an open surprise is found, with the surprise it belongs to", async () => {
  const m = await picture();
  const s = await surpriseWith(m);
  const row = await getViewableMedia(db, m);
  assert.ok(row);
  assert.equal(row.surpriseId, s);
  assert.equal(row.mime, "image/jpeg");
  assert.equal(row.storageKey.endsWith(".jpg"), true);
});

test("viewer media: an upload that no surprise uses yet is not viewable", async () => {
  assert.equal(await getViewableMedia(db, await picture()), null);
});

test("viewer media: a revoked surprise's files stop being viewable, and come back if it is not revoked", async () => {
  const m = await picture();
  const s = await surpriseWith(m);
  assert.ok(await getViewableMedia(db, m));
  assert.equal(await revokeOwnedSurprise(db, owner, s), true);
  assert.equal(await getViewableMedia(db, m), null);
  await db.update(surprises).set({ revoked: false }).where(eq(surprises.id, s));
  assert.ok(await getViewableMedia(db, m));
});

test("viewer media: unknown, malformed and hostile ids give null", async () => {
  for (const id of ["", "nope", "00000000-0000-4000-8000-000000000000", "../../etc/passwd", "' OR 1=1 --", "A".repeat(36), (await picture()).toUpperCase()]) {
    assert.equal(await getViewableMedia(db, id), null, id);
  }
});

test("viewer media: a deleted surprise leaves nothing viewable", async () => {
  const m = await picture();
  const s = await surpriseWith(m);
  await db.delete(surprises).where(eq(surprises.id, s));
  assert.equal(await getViewableMedia(db, m), null);
  assert.equal((await db.select().from(media).where(eq(media.id, m))).length, 0);
});
