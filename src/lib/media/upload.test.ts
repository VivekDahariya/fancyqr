import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { count, eq } from "drizzle-orm";
import sharp from "sharp";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { media, surprises, users } from "../../db/schema.ts";
import { newId } from "../auth/tokens.ts";
import { LIMITS } from "../deck/config.ts";
import { buildTemplate } from "../deck/templates.ts";
import type { Deck } from "../deck/types.ts";
import { createDeckSurprise, MSG_MEDIA_MISSING } from "../surprises/deck-service.ts";
import { createLocalStorage } from "../storage/local.ts";
import type { Storage } from "../storage/types.ts";
import { MEDIA_LIMITS } from "./config.ts";
import { deleteSurpriseWithFiles, sweepUnusedMedia } from "./cleanup.ts";
import { MSG_IMAGE_TYPE, MSG_STORE_FAILED } from "./messages.ts";
import { MSG_NO_SPACE, ownerMediaBytes, registerMedia } from "./service.ts";
import { SECRET, containsText, jpeg, png } from "./test-images.ts";
import { UNUSED_UPLOAD_MAX_AGE_SEC, uploadImage } from "./upload.ts";

let db: Db;
let cleanup: () => Promise<void>;
let dir: string;
let storage: Storage;

before(async () => {
  ({ db, cleanup } = await createTestDb());
  dir = await mkdtemp(join(tmpdir(), "fancyqr-media-"));
  storage = createLocalStorage(dir);
});
after(async () => {
  await cleanup();
  await rm(dir, { recursive: true, force: true });
});

async function newUser(): Promise<string> {
  const id = newId();
  await db.insert(users).values({ id, email: `${id}@example.com`, passwordHash: "x" });
  return id;
}
const files = async () => (await readdir(dir)).filter((f) => !f.startsWith(".")).sort();
const rowOf = async (id: string) => (await db.select().from(media).where(eq(media.id, id)))[0];
async function upload(owner: string, data?: Uint8Array) {
  const r = await uploadImage(db, storage, owner, data ?? (await jpeg(80, 60)));
  assert.ok(r.ok, !r.ok ? r.error : "");
  return r.value;
}
function deckWithImages(...ids: string[]): Deck {
  const deck = buildTemplate("title-message")!;
  ids.forEach((mediaId, i) => deck.slides[0].elements.push({ id: `pic${i}`, type: "image", mediaId, x: 0.1, y: 0.1, w: 0.3, h: 0.3, rotation: 0 }));
  return deck;
}
const input = (deck: Deck) => ({ title: "t", maxScans: 5, maxScansPerDevice: 2, maxViewers: 2, allowDownload: false, deckJson: JSON.stringify(deck) });
const surpriseCount = async () => (await db.select({ n: count() }).from(surprises))[0].n;

test("upload: a picture is stored without metadata, recorded for its owner, and sized correctly", async () => {
  const owner = await newUser();
  const original = await jpeg(300, 200, { exif: true });
  assert.ok(containsText(original, SECRET));
  const r = await upload(owner, original);
  assert.equal(r.kind, "image");
  assert.equal(r.mime, "image/jpeg");
  assert.deepEqual([r.width, r.height], [300, 200]);
  const row = await rowOf(r.id);
  assert.equal(row.ownerId, owner);
  assert.equal(row.surpriseId, null);
  assert.equal(row.bytes, r.bytes);
  assert.equal(row.mime, "image/jpeg");
  const stored = new Uint8Array(await readFile(join(dir, row.storageKey)));
  assert.equal(stored.length, row.bytes, "the recorded size is the stored size");
  assert.equal(containsText(stored, SECRET), false, "no metadata in the stored file");
  assert.equal((await sharp(stored).metadata()).exif, undefined);
  assert.match(row.storageKey, new RegExp(`^${r.id}\\.jpg$`));
});

test("upload: the file's name is chosen by the server from what the bytes are", async () => {
  const owner = await newUser();
  const r = await upload(owner, await png(20, 20));
  assert.equal(r.mime, "image/png");
  assert.equal((await rowOf(r.id)).storageKey, `${r.id}.png`);
});

test("upload: something that is not a picture stores nothing", async () => {
  const owner = await newUser();
  const before = await files();
  const r = await uploadImage(db, storage, owner, new TextEncoder().encode("<script>alert(1)</script>"));
  assert.deepEqual(r, { ok: false, error: MSG_IMAGE_TYPE });
  assert.deepEqual(await files(), before);
  assert.equal(await ownerMediaBytes(db, owner), 0);
});

test("upload: if the file cannot be written, the row is removed and no space is used", async () => {
  const owner = await newUser();
  const broken: Storage = { ...storage, put: async () => { throw new Error("disk full"); } };
  const r = await uploadImage(db, broken, owner, await jpeg(50, 50));
  assert.deepEqual(r, { ok: false, error: MSG_STORE_FAILED });
  assert.equal(await ownerMediaBytes(db, owner), 0);
  assert.equal((await db.select({ n: count() }).from(media).where(eq(media.ownerId, owner)))[0].n, 0);
});

test("upload: a full account is refused before anything is written", async () => {
  const owner = await newUser();
  const per = 7 * 1024 * 1024; // does not divide the limit evenly, so a real remainder is left
  const fills = Math.floor(MEDIA_LIMITS.accountBytes / per);
  for (let i = 0; i < fills; i++) {
    const f = await registerMedia(db, owner, { id: `${String(i).padStart(8, "0")}-2222-4222-8222-222222222222`, mime: "video/mp4", bytes: per, storageKey: `filler-v${i}` });
    assert.ok(f.ok, !f.ok ? f.error : "");
  }
  const left = MEDIA_LIMITS.accountBytes - (await ownerMediaBytes(db, owner));
  assert.ok(left < per);
  const small = await jpeg(500, 500);
  const fillTo = await registerMedia(db, owner, { id: "66666666-6666-4666-8666-666666666666", mime: "video/mp4", bytes: left, storageKey: "filler-last" });
  assert.ok(fillTo.ok);
  assert.equal(await ownerMediaBytes(db, owner), MEDIA_LIMITS.accountBytes, "exactly full");
  const before = await files();
  const r = await uploadImage(db, storage, owner, small);
  assert.deepEqual(r, { ok: false, error: MSG_NO_SPACE });
  assert.deepEqual(await files(), before, "no file written");
});

test("upload: another owner's space is not affected", async () => {
  const a = await newUser();
  const b = await newUser();
  await upload(a);
  assert.equal(await ownerMediaBytes(db, b), 0);
});

test("sweep: unused uploads older than the cut-off are removed with their files; newer, used and other owners' stay", async () => {
  const owner = await newUser();
  const other = await newUser();
  const old = await upload(owner);
  const fresh = await upload(owner);
  const used = await upload(owner);
  const strangers = await upload(other);
  const s = await createDeckSurprise(db, owner, input(deckWithImages(used.id)));
  assert.ok(s.ok);
  const long = new Date((Date.now() / 1000 - 3 * 24 * 3600) * 1000);
  for (const id of [old.id, used.id, strangers.id]) await db.update(media).set({ createdAt: long }).where(eq(media.id, id));
  const cutoff = Math.floor(Date.now() / 1000) - UNUSED_UPLOAD_MAX_AGE_SEC;
  assert.equal(await sweepUnusedMedia(db, storage, owner, cutoff), 1);
  const names = await files();
  assert.ok(!names.some((n) => n.startsWith(old.id)), "old unused file gone");
  assert.equal(await rowOf(old.id), undefined);
  assert.ok(await rowOf(fresh.id), "recent upload stays");
  assert.ok(await rowOf(used.id), "a file a surprise uses stays however old");
  assert.ok(await rowOf(strangers.id), "another owner's old upload is not touched");
  assert.ok(names.some((n) => n.startsWith(strangers.id)));
});

test("sweep: uploading again clears this owner's stale uploads, freeing their space", async () => {
  const owner = await newUser();
  const stale = await upload(owner);
  await db.update(media).set({ createdAt: new Date(0) }).where(eq(media.id, stale.id));
  const before = await ownerMediaBytes(db, owner);
  assert.ok(before > 0);
  const next = await upload(owner);
  assert.equal(await rowOf(stale.id), undefined);
  assert.equal(await ownerMediaBytes(db, owner), next.bytes);
});

test("save: a deck that uses the owner's uploads claims them in the same step as the surprise", async () => {
  const owner = await newUser();
  const a = await upload(owner);
  const b = await upload(owner);
  const r = await createDeckSurprise(db, owner, input(deckWithImages(a.id, b.id)));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal((await rowOf(a.id)).surpriseId, r.value.id);
  assert.equal((await rowOf(b.id)).surpriseId, r.value.id);
});

test("save: the same picture used twice in one deck is claimed once", async () => {
  const owner = await newUser();
  const a = await upload(owner);
  const r = await createDeckSurprise(db, owner, input(deckWithImages(a.id, a.id)));
  assert.ok(r.ok);
});

test("save: files that are missing, someone else's, already used, or the wrong kind are refused and nothing changes", async () => {
  const owner = await newUser();
  const thief = await newUser();
  const mine = await upload(owner);
  const theirs = await upload(thief);
  const taken = await upload(owner);
  const first = await createDeckSurprise(db, owner, input(deckWithImages(taken.id)));
  assert.ok(first.ok);
  const video = await registerMedia(db, owner, { id: "33333333-3333-4333-8333-333333333333", mime: "video/mp4", bytes: 1000, storageKey: "kind-test-video" });
  assert.ok(video.ok);
  const beforeRows = await surpriseCount();
  const cases: [string, Deck][] = [
    ["missing", deckWithImages("44444444-4444-4444-8444-444444444444")],
    ["someone else's", deckWithImages(theirs.id)],
    ["already used", deckWithImages(taken.id)],
    ["a video where a picture is expected", deckWithImages("33333333-3333-4333-8333-333333333333")],
    ["one good, one someone else's", deckWithImages(mine.id, theirs.id)],
  ];
  for (const [name, deck] of cases) {
    const r = await createDeckSurprise(db, owner, input(deck));
    assert.deepEqual(r, { ok: false, error: MSG_MEDIA_MISSING }, name);
  }
  assert.equal(await surpriseCount(), beforeRows, "no surprise was written");
  assert.equal((await rowOf(mine.id)).surpriseId, null, "the good file was not claimed by a refused save");
  assert.equal((await rowOf(theirs.id)).surpriseId, null);
  assert.equal((await rowOf(taken.id)).surpriseId, first.ok ? first.value.id : null, "still with its first surprise");
});

test("save: a video element must point at a video", async () => {
  const owner = await newUser();
  const pic = await upload(owner);
  const deck = buildTemplate("title-message")!;
  deck.slides[0].elements.push({ id: "v", type: "video", mediaId: pic.id, x: 0.1, y: 0.1, w: 0.3, h: 0.3, rotation: 0 });
  assert.deepEqual(await createDeckSurprise(db, owner, input(deck)), { ok: false, error: MSG_MEDIA_MISSING });
});

test("save: two saves racing for the same picture - exactly one wins, the other leaves nothing behind", async () => {
  const owner = await newUser();
  for (let round = 0; round < 8; round++) {
    const pic = await upload(owner);
    const before = await surpriseCount();
    const results = await Promise.all([createDeckSurprise(db, owner, input(deckWithImages(pic.id))), createDeckSurprise(db, owner, input(deckWithImages(pic.id)))]);
    const wins = results.filter((r) => r.ok);
    assert.equal(wins.length, 1, `round ${round}`);
    assert.equal(await surpriseCount(), before + 1, `round ${round}: one surprise row`);
    const win = wins[0];
    assert.equal((await rowOf(pic.id)).surpriseId, win.ok ? win.value.id : null);
  }
});

test("save: a deck without pictures still saves exactly as before", async () => {
  const owner = await newUser();
  const before = await surpriseCount();
  const r = await createDeckSurprise(db, owner, input(buildTemplate("title-message")!));
  assert.ok(r.ok);
  assert.equal(await surpriseCount(), before + 1);
});

test("delete: a surprise is removed together with its files; its owner's other uploads stay", async () => {
  const owner = await newUser();
  const a = await upload(owner);
  const b = await upload(owner);
  const loose = await upload(owner);
  const s = await createDeckSurprise(db, owner, input(deckWithImages(a.id, b.id)));
  assert.ok(s.ok);
  if (!s.ok) return;
  assert.equal(await deleteSurpriseWithFiles(db, storage, owner, s.value.id), true);
  const names = await files();
  assert.ok(!names.some((n) => n.startsWith(a.id) || n.startsWith(b.id)), "files removed from storage");
  assert.ok(names.some((n) => n.startsWith(loose.id)), "an unused upload is not touched");
  assert.equal(await rowOf(a.id), undefined);
  assert.equal(await rowOf(b.id), undefined);
  assert.ok(await rowOf(loose.id));
  assert.equal((await db.select({ n: count() }).from(surprises).where(eq(surprises.id, s.value.id)))[0].n, 0);
});

test("delete: someone else's surprise, or one that does not exist, changes nothing and touches no file", async () => {
  const owner = await newUser();
  const stranger = await newUser();
  const a = await upload(owner);
  const s = await createDeckSurprise(db, owner, input(deckWithImages(a.id)));
  assert.ok(s.ok);
  if (!s.ok) return;
  const removed: string[] = [];
  const spy: Storage = { ...storage, remove: async (k) => { removed.push(k); return storage.remove(k); } };
  assert.equal(await deleteSurpriseWithFiles(db, spy, stranger, s.value.id), false);
  assert.equal(await deleteSurpriseWithFiles(db, spy, owner, "no-such-surprise"), false);
  assert.deepEqual(removed, [], "storage was not touched");
  assert.ok((await files()).some((n) => n.startsWith(a.id)));
  assert.ok(await rowOf(a.id));
  assert.equal((await db.select({ n: count() }).from(surprises).where(eq(surprises.id, s.value.id)))[0].n, 1);
});

test("delete: if a file cannot be removed, the surprise stays so the owner can try again", async () => {
  const owner = await newUser();
  const a = await upload(owner);
  const s = await createDeckSurprise(db, owner, input(deckWithImages(a.id)));
  assert.ok(s.ok);
  if (!s.ok) return;
  const failing: Storage = { ...storage, remove: async () => { throw new Error("storage offline"); } };
  await assert.rejects(() => deleteSurpriseWithFiles(db, failing, owner, s.value.id), /storage offline/);
  assert.equal((await db.select({ n: count() }).from(surprises).where(eq(surprises.id, s.value.id)))[0].n, 1);
  assert.ok(await rowOf(a.id));
  assert.equal(await deleteSurpriseWithFiles(db, storage, owner, s.value.id), true, "and the retry works");
  assert.equal(await rowOf(a.id), undefined);
});

test("delete: a surprise with no files is deleted as before", async () => {
  const owner = await newUser();
  const s = await createDeckSurprise(db, owner, input(buildTemplate("title-message")!));
  assert.ok(s.ok);
  if (!s.ok) return;
  assert.equal(await deleteSurpriseWithFiles(db, storage, owner, s.value.id), true);
  assert.equal(await deleteSurpriseWithFiles(db, storage, owner, s.value.id), false, "already gone");
});

test("limits: a deck with too many pictures is refused by the deck rules before any file is looked at", async () => {
  const owner = await newUser();
  const ids = Array.from({ length: LIMITS.images + 1 }, (_, i) => `55555555-5555-4555-8555-${String(i).padStart(12, "0")}`);
  const r = await createDeckSurprise(db, owner, input(deckWithImages(...ids)));
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.error === MSG_MEDIA_MISSING, false);
});
