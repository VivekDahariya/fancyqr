import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { media, surprises, users, viewers } from "../../db/schema.ts";
import { newId } from "../auth/tokens.ts";
import { buildTemplate } from "../deck/templates.ts";
import type { Deck } from "../deck/types.ts";
import { registerMedia } from "../media/service.ts";
import { loadDeckForView } from "./content.ts";
import { createDeckSurprise } from "./deck-service.ts";
import { MSG_NOT_EDITABLE, updateDeckSurprise } from "./deck-update.ts";
import { DRAWING_LENGTH, MSG_NOT_FOUND, setSurpriseDrawing } from "./drawing.ts";
import { viewSurpriseByQr } from "./qr-view.ts";
import { createSurprise, viewSurprise } from "./service.ts";
import { MSG_MEDIA_MISSING } from "./deck-service.ts";

let db: Db;
let cleanup: () => Promise<void>;
let owner: string;
let other: string;

before(async () => {
  ({ db, cleanup } = await createTestDb());
  owner = newId();
  other = newId();
  await db.insert(users).values({ id: owner, email: "o@example.com", passwordHash: "x" });
  await db.insert(users).values({ id: other, email: "p@example.com", passwordHash: "x" });
});
after(async () => cleanup());

const drawingFrom = (seed: number) => {
  let a = seed >>> 0;
  let out = "";
  for (let i = 0; i < DRAWING_LENGTH; i++) { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; out += String((a >>> 24) % 8); }
  return out;
};
let seed = 100;

function input(deck: unknown, over: Record<string, unknown> = {}) {
  return { title: "Edited", maxScans: 7, maxScansPerDevice: 2, maxViewers: 4, allowDownload: true, deckJson: JSON.stringify(deck), ...over };
}
const base = (): Deck => buildTemplate("title-message")!;

async function upload(ownerId: string, kind: "image" | "video" = "image"): Promise<string> {
  const id = newId();
  const r = await registerMedia(db, ownerId, { id, mime: kind === "image" ? "image/png" : "video/mp4", bytes: 1000, storageKey: `k-${id}` });
  assert.ok(r.ok);
  return id;
}
function withPictures(ids: string[], videos: string[] = []): Deck {
  const d = base();
  for (const mediaId of ids) d.slides[0].elements.push({ id: `i-${mediaId.slice(0, 8)}`, type: "image", mediaId, x: 0.5, y: 0.5, w: 0.3, h: 0.3, rotation: 0 } as never);
  for (const mediaId of videos) d.slides[0].elements.push({ id: `v-${mediaId.slice(0, 8)}`, type: "video", mediaId, x: 0.5, y: 0.5, w: 0.3, h: 0.3, rotation: 0 } as never);
  return d;
}
async function make(ownerId: string, deck: Deck = base(), title = "Original") {
  const r = await createDeckSurprise(db, ownerId, { title, maxScans: 10, maxScansPerDevice: 3, maxViewers: 3, allowDownload: false, deckJson: JSON.stringify(deck) });
  assert.ok(r.ok);
  if (!r.ok) throw new Error("setup");
  const d = drawingFrom(seed++);
  assert.ok((await setSurpriseDrawing(db, ownerId, r.value.id, d)).ok);
  return { id: r.value.id, token: r.value.shareToken, drawing: d };
}
async function row(id: string) { const [r] = await db.select().from(surprises).where(eq(surprises.id, id)); return r; }
async function deviceCount(id: string) { return (await db.select().from(viewers).where(eq(viewers.surpriseId, id))).length; }
async function owns(id: string) { return (await db.select({ id: media.id }).from(media).where(eq(media.surpriseId, id))).map((r) => r.id).sort(); }
async function use(s: { token: string; drawing: string }, device: string) { return viewSurpriseByQr(db, s.token, s.drawing, device); }

test("update: the new text, title and limits are saved, and the QR is untouched", async () => {
  const s = await make(owner);
  const before = await row(s.id);
  const deck = base();
  deck.slides[0].background = { kind: "solid", color: "#112233" };
  const r = await updateDeckSurprise(db, owner, s.id, input(deck));
  assert.ok(r.ok);
  const after = await row(s.id);
  assert.equal(after.title, "Edited");
  assert.equal(after.maxScans, 7);
  assert.equal(after.maxScansPerDevice, 2);
  assert.equal(after.maxViewers, 4);
  assert.equal(after.allowDownload, true);
  assert.deepEqual(JSON.parse(after.content!), deck);
  assert.equal(after.shareToken, before.shareToken, "same token");
  assert.equal(after.drawing, before.drawing, "same drawing");
  assert.equal(after.drawingDigest, before.drawingDigest);
  assert.equal(after.ownerId, owner);
  assert.equal(after.revoked, before.revoked);
  assert.equal(after.createdAt.getTime(), before.createdAt.getTime());
  assert.deepEqual(await loadDeckForView(db, s.token), deck, "the viewer gets the new deck");
});

test("update: every edit starts the count again - views used and devices seen are cleared", async () => {
  const s = await make(owner);
  for (const d of ["a", "b", "c"]) assert.equal((await use(s, `dev-${d}`)).status, "ok");
  assert.equal((await row(s.id)).scansUsed, 3);
  assert.equal(await deviceCount(s.id), 3);
  const r = await updateDeckSurprise(db, owner, s.id, input(base(), { title: "Same deck, new title" }));
  assert.ok(r.ok);
  assert.equal((await row(s.id)).scansUsed, 0);
  assert.equal(await deviceCount(s.id), 0);
  assert.equal((await use(s, "dev-a")).status, "ok", "a device that had used the old surprise can open it again");
  assert.equal((await row(s.id)).scansUsed, 1);
});

test("update: an edit reopens a surprise whose views were all used", async () => {
  const s = await make(owner);
  await db.update(surprises).set({ maxScans: 1 }).where(eq(surprises.id, s.id));
  assert.equal((await use(s, "d1")).status, "ok");
  assert.equal((await use(s, "d1")).status, "limit_reached");
  assert.ok((await updateDeckSurprise(db, owner, s.id, input(base(), { maxScans: 2, maxScansPerDevice: 2 }))).ok);
  assert.equal((await use(s, "d1")).status, "ok");
});

test("update: a revoked surprise stays revoked", async () => {
  const s = await make(owner);
  await db.update(surprises).set({ revoked: true }).where(eq(surprises.id, s.id));
  assert.ok((await updateDeckSurprise(db, owner, s.id, input(base()))).ok);
  assert.equal((await row(s.id)).revoked, true);
  assert.equal((await use(s, "d1")).status, "not_found");
});

test("update: a refused edit changes nothing - not the content, not the count, not the devices", async () => {
  const s = await make(owner);
  assert.equal((await use(s, "d1")).status, "ok");
  const before = await row(s.id);
  const cases: [string, unknown][] = [
    ["empty deck", input({ ...base(), slides: [{ ...base().slides[0], elements: [] }] })],
    ["title missing", input(base(), { title: "   " })],
    ["limit zero", input(base(), { maxScans: 0 })],
    ["per device above total", input(base(), { maxScansPerDevice: 9, maxScans: 3 })],
    ["not json", input("not json" as never, { deckJson: "{{" })],
    ["no object", null],
  ];
  for (const [name, bad] of cases) {
    const r = await updateDeckSurprise(db, owner, s.id, bad);
    assert.equal(r.ok, false, name);
    const now = await row(s.id);
    assert.deepEqual(now, before, `${name}: row untouched`);
    assert.equal(await deviceCount(s.id), 1, `${name}: devices kept`);
  }
});

test("update: someone else's surprise, a missing one and odd ids all say not found, and nothing changes", async () => {
  const s = await make(owner);
  assert.equal((await use(s, "d1")).status, "ok");
  const before = await row(s.id);
  for (const id of [s.id, "no-such-id", "", "x".repeat(65), 5, null, undefined, { id: s.id }]) {
    const who = id === s.id ? other : owner;
    const r = await updateDeckSurprise(db, who, id, input(base()));
    assert.deepEqual(r, { ok: false, error: MSG_NOT_FOUND }, String(id));
  }
  assert.deepEqual(await row(s.id), before);
  assert.equal(await deviceCount(s.id), 1);
});

test("update: a surprise made with the old form cannot be edited here, and is left alone", async () => {
  const legacy = await createSurprise(db, owner, { title: "Old", textBody: "Hi", maxScans: 5, maxViewers: 3 });
  assert.ok(legacy.ok);
  if (!legacy.ok) return;
  const before = await row(legacy.value.id);
  assert.deepEqual(await updateDeckSurprise(db, owner, legacy.value.id, input(base())), { ok: false, error: MSG_NOT_EDITABLE });
  assert.deepEqual(await row(legacy.value.id), before);
});

test("update: files already in the surprise stay, new ones are claimed, dropped ones are released and named", async () => {
  const p1 = await upload(owner);
  const p2 = await upload(owner);
  const v1 = await upload(owner, "video");
  const s = await make(owner, withPictures([p1, p2]));
  assert.deepEqual(await owns(s.id), [p1, p2].sort());

  const p3 = await upload(owner);
  const r = await updateDeckSurprise(db, owner, s.id, input(withPictures([p2, p3], [v1])));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.value.released, [p1]);
  assert.deepEqual(await owns(s.id), [p2, p3, v1].sort());
  const [dropped] = await db.select().from(media).where(eq(media.id, p1));
  assert.equal(dropped.surpriseId, null, "the dropped picture is no longer part of any surprise");
  assert.equal(dropped.ownerId, owner, "...but is still the owner's file until it is removed");
});

test("update: dropping every file releases them all", async () => {
  const p1 = await upload(owner);
  const v1 = await upload(owner, "video");
  const s = await make(owner, withPictures([p1], [v1]));
  const r = await updateDeckSurprise(db, owner, s.id, input(base()));
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual([...r.value.released].sort(), [p1, v1].sort());
  assert.deepEqual(await owns(s.id), []);
});

test("update: a file that cannot be used refuses the WHOLE edit - nothing is claimed, released, reset or changed", async () => {
  const mine = await upload(owner);
  const theirs = await upload(other);
  const taken = await upload(owner);
  const wrongKind = await upload(owner, "video");
  const fresh = await upload(owner);
  const s = await make(owner, withPictures([mine]));
  await make(owner, withPictures([taken]));
  assert.equal((await use(s, "d1")).status, "ok");
  const before = await row(s.id);

  const bad: [string, Deck][] = [
    ["another account's file", withPictures([mine, fresh, theirs])],
    ["a file used by another surprise", withPictures([mine, fresh, taken])],
    ["a video id used as a picture", withPictures([mine, fresh, wrongKind])],
    ["a file that does not exist", withPictures([mine, fresh, newId()])],
  ];
  for (const [name, deck] of bad) {
    const r = await updateDeckSurprise(db, owner, s.id, input(deck));
    assert.deepEqual(r, { ok: false, error: MSG_MEDIA_MISSING }, name);
    assert.deepEqual(await row(s.id), before, `${name}: surprise untouched`);
    assert.equal(await deviceCount(s.id), 1, `${name}: devices kept`);
    assert.deepEqual(await owns(s.id), [mine], `${name}: still holds only its own file`);
    const [f] = await db.select().from(media).where(eq(media.id, fresh));
    assert.equal(f.surpriseId, null, `${name}: the valid new file was not claimed`);
  }
});

test("update: two edits racing for the same new file - exactly one gets it", async () => {
  const f = await upload(owner);
  const a = await make(owner);
  const b = await make(owner);
  const [ra, rb] = await Promise.all([
    updateDeckSurprise(db, owner, a.id, input(withPictures([f]))),
    updateDeckSurprise(db, owner, b.id, input(withPictures([f]))),
  ]);
  assert.equal([ra, rb].filter((r) => r.ok).length, 1);
  const [fr] = await db.select().from(media).where(eq(media.id, f));
  assert.ok(fr.surpriseId === a.id || fr.surpriseId === b.id, "the file belongs to exactly one of them");
  const loser = fr.surpriseId === a.id ? b.id : a.id;
  assert.deepEqual(await owns(loser), []);
  assert.equal(JSON.parse((await row(loser)).content!).slides[0].elements.some((e: { type: string }) => e.type === "image"), false, "the loser's deck was not changed");
});

test("update: the QR opens the new version and the old QR image still works (same token, same drawing)", async () => {
  const s = await make(owner);
  const deck = base();
  assert.ok((await updateDeckSurprise(db, owner, s.id, input(deck, { title: "Brand new" }))).ok);
  const opened = await use(s, "friend");
  assert.equal(opened.status, "ok");
  if (opened.status === "ok") assert.equal(opened.surprise.title, "Brand new");
});

test("update: a plain share-token view (no drawing) of an edited surprise counts from zero too", async () => {
  const s = await make(owner);
  assert.equal((await viewSurprise(db, s.token, "x")).status, "ok");
  assert.ok((await updateDeckSurprise(db, owner, s.id, input(base()))).ok);
  assert.equal((await row(s.id)).scansUsed, 0);
});

test("update: a refused edit that would also drop a file keeps that file - nothing is released unless the edit is saved", async () => {
  const keepMe = await upload(owner);
  const theirs = await upload(other);
  const s = await make(owner, withPictures([keepMe]));
  const before = await row(s.id);
  const r = await updateDeckSurprise(db, owner, s.id, input(withPictures([theirs])));
  assert.deepEqual(r, { ok: false, error: MSG_MEDIA_MISSING });
  assert.deepEqual(await owns(s.id), [keepMe], "the file the edit would have dropped is still the surprise's");
  assert.deepEqual(await row(s.id), before);
});

test("update: someone else's old-form surprise looks exactly like a missing one", async () => {
  const legacy = await createSurprise(db, other, { title: "Old", textBody: "Hi", maxScans: 5, maxViewers: 3 });
  assert.ok(legacy.ok);
  if (!legacy.ok) return;
  assert.deepEqual(await updateDeckSurprise(db, owner, legacy.value.id, input(base())), { ok: false, error: MSG_NOT_FOUND });
});

test("update: every statement that changes a surprise or a file is scoped to the owner (source guard)", async () => {
  const text = await readFile("src/lib/surprises/deck-update.ts", "utf8");
  assert.match(text, /WHERE id = \? AND owner_id = \? AND content IS NOT NULL/);
  assert.match(text, /WHERE owner_id = \? AND surprise_id IS NULL AND id IN/);
  assert.match(text, /WHERE surprise_id = \? AND owner_id = \?/);
  assert.match(text, /DELETE FROM viewers WHERE surprise_id = \? AND changes\(\) > 0/);
  const q = await readFile("src/lib/surprises/qr-replace.ts", "utf8");
  assert.match(q, /WHERE id = \? AND owner_id = \? AND drawing IS NOT NULL/);
  assert.match(q, /DELETE FROM viewers WHERE surprise_id = \? AND changes\(\) > 0/);
});
