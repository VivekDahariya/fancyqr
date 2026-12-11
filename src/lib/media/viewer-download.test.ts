import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { surprises, users } from "../../db/schema.ts";
import { newId } from "../auth/tokens.ts";
import { buildTemplate } from "../deck/templates.ts";
import { createDeckSurprise } from "../surprises/deck-service.ts";
import { revokeOwnedSurprise } from "../surprises/service.ts";
import { registerMedia } from "./service.ts";
import { getDownloadableMedia } from "./viewer-download.ts";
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
async function upload(kind: "image" | "video" = "image"): Promise<string> {
  const id = `${String(++n).padStart(8, "0")}-bbbb-4bbb-8bbb-bbbbbbbbbbbb`;
  const r = await registerMedia(db, owner, { id, mime: kind === "image" ? "image/png" : "video/mp4", bytes: 1000, storageKey: `k-${n}.${kind === "image" ? "png" : "mp4"}` });
  assert.ok(r.ok);
  return id;
}
async function surpriseWith(mediaId: string, kind: "image" | "video", allowDownload: boolean): Promise<string> {
  const deck = buildTemplate("blank")!;
  deck.slides[0].elements.push({ id: "m", type: kind, mediaId, x: 0.1, y: 0.1, w: 0.3, h: 0.3, rotation: 0 });
  const r = await createDeckSurprise(db, owner, { title: "t", maxScans: 5, maxScansPerDevice: 2, maxViewers: 2, allowDownload, deckJson: JSON.stringify(deck) });
  assert.ok(r.ok);
  return r.ok ? r.value.id : "";
}

test("download lookup: a picture or video of an open surprise that allows saving is found, with its surprise", async () => {
  for (const kind of ["image", "video"] as const) {
    const m = await upload(kind);
    const s = await surpriseWith(m, kind, true);
    const row = await getDownloadableMedia(db, m);
    assert.ok(row, kind);
    assert.equal(row.surpriseId, s);
    assert.equal(row.kind, kind);
  }
});

test("download lookup: when the maker did not allow saving, the file can be shown but not saved", async () => {
  const m = await upload();
  await surpriseWith(m, "image", false);
  assert.equal(await getDownloadableMedia(db, m), null);
  assert.ok(await getViewableMedia(db, m), "it is still viewable");
});

test("download lookup: the setting is read each time (turning it on later opens it, off closes it again)", async () => {
  const m = await upload();
  const s = await surpriseWith(m, "image", false);
  assert.equal(await getDownloadableMedia(db, m), null);
  await db.update(surprises).set({ allowDownload: true }).where(eq(surprises.id, s));
  assert.ok(await getDownloadableMedia(db, m));
  await db.update(surprises).set({ allowDownload: false }).where(eq(surprises.id, s));
  assert.equal(await getDownloadableMedia(db, m), null);
});

test("download lookup: an unused upload, a revoked surprise and malformed ids are not downloadable", async () => {
  assert.equal(await getDownloadableMedia(db, await upload()), null);
  const m = await upload();
  const s = await surpriseWith(m, "image", true);
  assert.ok(await getDownloadableMedia(db, m));
  assert.equal(await revokeOwnedSurprise(db, owner, s), true);
  assert.equal(await getDownloadableMedia(db, m), null);
  for (const bad of ["", "nope", "../x", m.toUpperCase().replace(/B/g, "B") + "x", "00000000-0000-0000-0000-000000000000"]) {
    assert.equal(await getDownloadableMedia(db, bad), null, bad);
  }
});

test("download lookup: one surprise's setting never opens another surprise's files", async () => {
  const open = await upload();
  const closed = await upload();
  await surpriseWith(open, "image", true);
  await surpriseWith(closed, "image", false);
  assert.ok(await getDownloadableMedia(db, open));
  assert.equal(await getDownloadableMedia(db, closed), null);
});
