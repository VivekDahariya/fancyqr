import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { media, surprises, users } from "../../db/schema.ts";
import { newId } from "../auth/tokens.ts";
import { createSurprise, deleteOwnedSurprise } from "../surprises/service.ts";
import type { Storage } from "../storage/types.ts";
import { MEDIA_LIMITS, mediaKindFor } from "./config.ts";
import {
  MSG_BAD_TYPE,
  MSG_EMPTY_FILE,
  MSG_IMAGE_TOO_BIG,
  MSG_NO_SPACE,
  MSG_VIDEO_TOO_BIG,
  deleteOwnedMedia,
  getOwnedMedia,
  ownerMediaBytes,
  registerMedia,
} from "./service.ts";

let db: Db;
let cleanup: () => Promise<void>;
const MB = 1024 * 1024;

before(async () => {
  ({ db, cleanup } = await createTestDb());
});
after(async () => {
  await cleanup();
});

async function newUser(): Promise<string> {
  const id = newId();
  await db.insert(users).values({ id, email: `${id}@example.com`, passwordHash: "x" });
  return id;
}

function reg(ownerId: string, over: Partial<{ id: unknown; mime: unknown; bytes: unknown; storageKey: unknown }> = {}) {
  const id = newId();
  return registerMedia(db, ownerId, { id, mime: "image/jpeg", bytes: 1000, storageKey: id, ...over });
}


/** drizzle wraps the SQLite message in .cause; collect the whole chain. */
function errText(e: unknown): string {
  const parts: string[] = [];
  for (let cur: unknown = e; cur instanceof Error; cur = (cur as { cause?: unknown }).cause) parts.push(cur.message);
  return parts.join(" | ");
}

function memoryStorage(): Storage & { files: Map<string, Uint8Array>; failRemove: boolean } {
  const files = new Map<string, Uint8Array>();
  const s = {
    files,
    failRemove: false,
    async put(key: string, data: Uint8Array) { files.set(key, data); },
    async stat(key: string) { const f = files.get(key); return f ? { size: f.length } : null; },
    async read() { return null; },
    async remove(key: string) { if (s.failRemove) throw new Error("disk error"); files.delete(key); },
  };
  return s;
}

test("media config: only the five supported types are known, and prototype names are not types", () => {
  for (const [mime, kind] of [["image/jpeg", "image"], ["image/png", "image"], ["image/webp", "image"], ["video/mp4", "video"], ["video/webm", "video"]] as const) {
    assert.equal(mediaKindFor(mime), kind);
  }
  for (const m of ["image/gif", "image/svg+xml", "text/html", "video/quicktime", "application/pdf", "", "toString", "__proto__", "constructor", 5, null, undefined]) {
    assert.equal(mediaKindFor(m), null, String(m));
  }
});

test("media: registering a file stores an unattached row for its owner", async () => {
  const owner = await newUser();
  const r = await reg(owner, { mime: "video/mp4", bytes: 2000 });
  assert.ok(r.ok);
  if (r.ok) {
    const got = await getOwnedMedia(db, owner, r.value.id);
    assert.deepEqual(got, { id: r.value.id, ownerId: owner, surpriseId: null, kind: "video", mime: "video/mp4", bytes: 2000, storageKey: r.value.storageKey });
  }
});

test("media: wrong types, empty files and oversize files are refused with clear messages", async () => {
  const owner = await newUser();
  for (const mime of ["image/gif", "text/html", "video/quicktime", "", null, 5]) {
    const r = await reg(owner, { mime });
    assert.deepEqual(r, { ok: false, error: MSG_BAD_TYPE }, String(mime));
  }
  for (const bytes of [0, -5, 1.5, Number.NaN, Infinity, "100", null]) {
    const r = await reg(owner, { bytes });
    assert.deepEqual(r, { ok: false, error: MSG_EMPTY_FILE }, String(bytes));
  }
  assert.deepEqual(await reg(owner, { mime: "image/png", bytes: MEDIA_LIMITS.imageBytes + 1 }), { ok: false, error: MSG_IMAGE_TOO_BIG });
  assert.deepEqual(await reg(owner, { mime: "video/webm", bytes: MEDIA_LIMITS.videoBytes + 1 }), { ok: false, error: MSG_VIDEO_TOO_BIG });
  assert.ok((await reg(owner, { mime: "image/png", bytes: MEDIA_LIMITS.imageBytes })).ok, "exactly 5 MB image is fine");
  assert.ok((await reg(owner, { mime: "video/webm", bytes: MEDIA_LIMITS.videoBytes })).ok, "exactly 50 MB video is fine");
  assert.equal(await ownerMediaBytes(db, owner), MEDIA_LIMITS.imageBytes + MEDIA_LIMITS.videoBytes, "refused files left no rows");
});

test("media: ids and storage keys must be well-formed (no path tricks)", async () => {
  const owner = await newUser();
  for (const id of ["not-a-uuid", "", 5, null, newId().toUpperCase()]) assert.equal((await reg(owner, { id })).ok, false, String(id));
  for (const storageKey of ["../x", "a/b", ".hidden", "", null, 5]) assert.equal((await reg(owner, { storageKey })).ok, false, String(storageKey));
});

test("media: the account limit is exact - the last byte fits, one more does not", async () => {
  const owner = await newUser();
  // 3 x 50 MB videos = exactly 150 MB
  for (let i = 0; i < 3; i++) assert.ok((await reg(owner, { mime: "video/mp4", bytes: 50 * MB })).ok, `video ${i + 1}`);
  assert.equal(await ownerMediaBytes(db, owner), MEDIA_LIMITS.accountBytes);
  assert.deepEqual(await reg(owner, { bytes: 1 }), { ok: false, error: MSG_NO_SPACE });
  assert.equal(await ownerMediaBytes(db, owner), MEDIA_LIMITS.accountBytes, "refusal changed nothing");
});

test("media: one byte under the account limit leaves room for exactly one more byte", async () => {
  const owner = await newUser();
  for (let i = 0; i < 2; i++) assert.ok((await reg(owner, { mime: "video/mp4", bytes: 50 * MB })).ok);
  assert.ok((await reg(owner, { mime: "video/mp4", bytes: 50 * MB - 1 })).ok);
  assert.ok((await reg(owner, { bytes: 1 })).ok);
  assert.deepEqual(await reg(owner, { bytes: 1 }), { ok: false, error: MSG_NO_SPACE });
});

test("media: simultaneous uploads can never push an account over its limit", async () => {
  const owner = await newUser();
  // 30 simultaneous 5 MB images = 150 MB would exactly fit, 40 would not: fire 40 and see that no more than 30 get in
  const results = await Promise.all(Array.from({ length: 40 }, () => reg(owner, { mime: "image/png", bytes: 5 * MB })));
  const accepted = results.filter((r) => r.ok).length;
  assert.equal(accepted, 30);
  assert.equal(await ownerMediaBytes(db, owner), MEDIA_LIMITS.accountBytes);
  for (const r of results) if (!r.ok) assert.equal(r.error, MSG_NO_SPACE);
});

test("media: each account has its own allowance", async () => {
  const a = await newUser();
  const b = await newUser();
  for (let i = 0; i < 3; i++) await reg(a, { mime: "video/mp4", bytes: 50 * MB });
  assert.equal((await reg(a, { bytes: 1 })).ok, false);
  assert.ok((await reg(b, { mime: "video/mp4", bytes: 50 * MB })).ok);
});

test("media: a file can only be read or deleted by its owner", async () => {
  const a = await newUser();
  const b = await newUser();
  const r = await reg(a);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(await getOwnedMedia(db, b, r.value.id), null);
  const storage = memoryStorage();
  storage.files.set(r.value.storageKey, new Uint8Array(5));
  assert.equal(await deleteOwnedMedia(db, storage, b, r.value.id), false);
  assert.ok(storage.files.has(r.value.storageKey), "someone else's delete touched the file");
  assert.ok(await getOwnedMedia(db, a, r.value.id), "someone else's delete removed the row");
  assert.equal(await deleteOwnedMedia(db, storage, a, r.value.id), true);
  assert.equal(storage.files.has(r.value.storageKey), false);
  assert.equal(await getOwnedMedia(db, a, r.value.id), null);
  assert.equal(await deleteOwnedMedia(db, storage, a, r.value.id), false, "second delete is a clean no");
});

test("media: deleting frees the space again", async () => {
  const owner = await newUser();
  const r1 = await reg(owner, { mime: "video/mp4", bytes: 50 * MB });
  await reg(owner, { mime: "video/mp4", bytes: 50 * MB });
  await reg(owner, { mime: "video/mp4", bytes: 50 * MB });
  assert.equal((await reg(owner, { bytes: 1 })).ok, false);
  assert.ok(r1.ok);
  if (r1.ok) await deleteOwnedMedia(db, memoryStorage(), owner, r1.value.id);
  assert.ok((await reg(owner, { mime: "video/mp4", bytes: 50 * MB })).ok);
});

test("media: if removing the stored file fails, the row stays so the owner can retry", async () => {
  const owner = await newUser();
  const r = await reg(owner);
  assert.ok(r.ok);
  if (!r.ok) return;
  const storage = memoryStorage();
  storage.files.set(r.value.storageKey, new Uint8Array(5));
  storage.failRemove = true;
  await assert.rejects(() => deleteOwnedMedia(db, storage, owner, r.value.id), /disk error/);
  assert.ok(await getOwnedMedia(db, owner, r.value.id), "row must remain");
  storage.failRemove = false;
  assert.equal(await deleteOwnedMedia(db, storage, owner, r.value.id), true);
});

test("media: deleting a surprise deletes the file rows that belong to it, and only those", async () => {
  const owner = await newUser();
  const s = await createSurprise(db, owner, { title: "t", textBody: "b", maxScans: 3, maxViewers: 3 });
  assert.ok(s.ok);
  if (!s.ok) return;
  const attached = await reg(owner);
  const loose = await reg(owner);
  assert.ok(attached.ok && loose.ok);
  if (!attached.ok || !loose.ok) return;
  await db.update(media).set({ surpriseId: s.value.id }).where(eq(media.id, attached.value.id));
  assert.ok(await deleteOwnedSurprise(db, owner, s.value.id));
  assert.equal(await getOwnedMedia(db, owner, attached.value.id), null, "cascade removed the attached row");
  assert.ok(await getOwnedMedia(db, owner, loose.value.id), "unattached upload must survive");
});

test("media: deleting a user deletes all their file rows", async () => {
  const owner = await newUser();
  const r = await reg(owner);
  assert.ok(r.ok);
  await db.delete(users).where(eq(users.id, owner));
  if (r.ok) assert.equal(await getOwnedMedia(db, owner, r.value.id), null);
});

test("media: a file cannot point at a surprise that does not exist, and two files cannot share a storage key", async () => {
  const owner = await newUser();
  const r = await reg(owner);
  assert.ok(r.ok);
  if (!r.ok) return;
  await assert.rejects(() => db.update(media).set({ surpriseId: "no-such-surprise" }).where(eq(media.id, r.value.id)), (e) => /FOREIGN KEY/i.test(errText(e)));
  const dup = await reg(owner, { storageKey: r.value.storageKey }).catch((e: Error) => e);
  assert.ok(dup instanceof Error && /UNIQUE constraint failed: media\.storage_key/i.test(errText(dup)), "duplicate storage key must be refused by the database: " + (dup instanceof Error ? errText(dup) : "it was accepted"));
});

test("surprises: the new content column exists, is empty on new rows, and holds text", async () => {
  const owner = await newUser();
  const s = await createSurprise(db, owner, { title: "t", textBody: "b", maxScans: 3, maxViewers: 3 });
  assert.ok(s.ok);
  if (!s.ok) return;
  const before = await db.select({ content: surprises.content }).from(surprises).where(eq(surprises.id, s.value.id));
  assert.equal(before[0].content, null);
  await db.update(surprises).set({ content: '{"v":1}' }).where(eq(surprises.id, s.value.id));
  const after2 = await db.select({ content: surprises.content }).from(surprises).where(eq(surprises.id, s.value.id));
  assert.equal(after2[0].content, '{"v":1}');
});
