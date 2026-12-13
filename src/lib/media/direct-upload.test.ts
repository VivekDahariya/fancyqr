import { test, before, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { count, eq } from "drizzle-orm";
import sharp from "sharp";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { media, uploadIntents, users } from "../../db/schema.ts";
import { newId } from "../auth/tokens.ts";
import { createR2Storage } from "../storage/r2.ts";
import { startFakeS3, type FakeS3 } from "../storage/test-s3.ts";
import type { Storage } from "../storage/types.ts";
import { createLocalStorage } from "../storage/local.ts";
import { MEDIA_LIMITS } from "./config.ts";
import {
  INTENT_TTL_SEC,
  MAX_PENDING_UPLOADS,
  MSG_BAD_START,
  MSG_FINISH_FAILED,
  MSG_NOT_DIRECT,
  MSG_TOO_MANY_PENDING,
  MSG_UPLOAD_GONE,
  MSG_UPLOAD_INCOMPLETE,
  PRESIGN_SEC,
  STAGING_CONTENT_TYPE,
  canUploadDirectly,
  finishDirectUpload,
  startDirectUpload,
  sweepExpiredUploads,
  whyStorageFailed,
  type StartedUpload,
} from "./direct-upload.ts";
import { MSG_EMPTY_FILE, MSG_IMAGE_TOO_BIG, MSG_STORE_FAILED } from "./messages.ts";
import { MSG_NO_SPACE, MSG_VIDEO_TOO_BIG, registerMedia } from "./service.ts";
import { SECRET, containsText, jpeg, png } from "./test-images.ts";
import { VIDEO_SECRET, hasText, mp4 } from "./test-videos.ts";
import { MSG_VIDEO_TYPE } from "./video-messages.ts";

let db: Db;
let cleanup: () => Promise<void>;
let fake: FakeS3;
let storage: Storage;
const MB = 1024 * 1024;

before(async () => {
  ({ db, cleanup } = await createTestDb());
  fake = await startFakeS3();
  storage = createR2Storage({ endpoint: fake.endpoint, bucket: fake.bucket, accessKeyId: fake.accessKeyId, secretAccessKey: fake.secretAccessKey });
});
beforeEach(() => {
  fake.objects.clear();
});
after(async () => {
  await cleanup();
  await fake.close();
});

async function newUser(): Promise<string> {
  const id = newId();
  await db.insert(users).values({ id, email: `${id}@example.com`, passwordHash: "x" });
  return id;
}
const now = () => Math.floor(Date.now() / 1000);
const intentsOf = async (owner: string) => (await db.select().from(uploadIntents).where(eq(uploadIntents.ownerId, owner)));
const mediaOf = async (owner: string) => (await db.select().from(media).where(eq(media.ownerId, owner)));
const stagedKeys = () => [...fake.objects.keys()].filter((k) => k.startsWith("up-"));

async function start(owner: string, kind: unknown, size: unknown, at = now(), s: Storage = storage): Promise<StartedUpload> {
  const r = await startDirectUpload(db, s, owner, { kind, size }, at);
  assert.ok(r.ok, !r.ok ? r.error : "");
  return r.value;
}
async function send(target: StartedUpload, data: Uint8Array): Promise<number> {
  return (await fetch(target.url, { method: target.method, headers: target.headers, body: data as BodyInit })).status;
}
async function whole(kind: "image" | "video", owner: string, data: Uint8Array, at = now()) {
  const t = await start(owner, kind, data.length, at);
  assert.equal(await send(t, data), 200);
  return { t, finished: await finishDirectUpload(db, storage, owner, t.uploadId, at) };
}

test("direct upload: a picture goes start, upload, finish and comes out re-encoded without metadata", async () => {
  const owner = await newUser();
  const original = await jpeg(300, 200, { exif: true });
  assert.ok(containsText(original, SECRET));
  const { t, finished } = await whole("image", owner, original);
  assert.ok(finished.ok, !finished.ok ? finished.error : "");
  const r = finished.value;
  assert.equal(r.kind, "image");
  assert.equal(r.id, t.uploadId);
  assert.deepEqual([(r as { width: number }).width, (r as { height: number }).height], [300, 200]);
  const rows = await mediaOf(owner);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].storageKey, `${r.id}.jpg`);
  assert.equal(rows[0].surpriseId, null);
  const stored = fake.objects.get(rows[0].storageKey)!;
  assert.equal(stored.data.length, rows[0].bytes, "the recorded size is the stored size");
  assert.equal(containsText(new Uint8Array(stored.data), SECRET), false, "no metadata in the stored file");
  assert.equal((await sharp(stored.data).metadata()).exif, undefined);
  assert.deepEqual(stagedKeys(), [], "the staged file is gone");
  assert.deepEqual(await intentsOf(owner), [], "the reservation is gone");
});

test("direct upload: a video is cleaned in place and stored under its own key", async () => {
  const owner = await newUser();
  const original = mp4({ notes: true });
  const { finished } = await whole("video", owner, original);
  assert.ok(finished.ok, !finished.ok ? finished.error : "");
  assert.equal(finished.value.kind, "video");
  const row = (await mediaOf(owner))[0];
  assert.equal(row.mime, "video/mp4");
  assert.equal(row.storageKey, `${row.id}.mp4`);
  const stored = new Uint8Array(fake.objects.get(row.storageKey)!.data);
  assert.equal(stored.length, original.length, "cleaned without moving a byte");
  assert.ok(hasText(original, VIDEO_SECRET), "the test video really has the secret");
  assert.equal(hasText(stored, VIDEO_SECRET), false);
  assert.deepEqual(stagedKeys(), []);
});

test("direct upload: the staged file is plain bytes whatever the browser claims, and the address allows exactly that", async () => {
  const owner = await newUser();
  const data = await png(20, 20);
  const t = await start(owner, "image", data.length);
  assert.deepEqual(t.headers, { "Content-Type": STAGING_CONTENT_TYPE });
  assert.equal(new URL(t.url).searchParams.get("X-Amz-Expires"), String(PRESIGN_SEC));
  assert.equal(await send(t, data), 200);
  const staged = [...fake.objects.entries()].find(([k]) => k === `up-${t.uploadId}`)!;
  assert.equal(staged[1].contentType, STAGING_CONTENT_TYPE);
  assert.equal(await fetch(t.url, { method: "PUT", headers: { "Content-Type": "image/png" }, body: data as BodyInit }).then((r) => r.status), 403);
  assert.equal(await fetch(t.url, { method: "PUT", headers: t.headers, body: new Uint8Array(data.length + 1) as BodyInit }).then((r) => r.status), 403);
});

test("direct upload: only the right kinds and sizes can start, and nothing is reserved for a refusal", async () => {
  const owner = await newUser();
  const refuse = async (kind: unknown, size: unknown, message: string) => {
    assert.deepEqual(await startDirectUpload(db, storage, owner, { kind, size }), { ok: false, error: message }, `${String(kind)} ${String(size)}`);
  };
  for (const kind of ["audio", "", null, undefined, 5, {}, "IMAGE"]) await refuse(kind, 100, MSG_BAD_START);
  for (const size of [1.5, Number.NaN, "100", null, undefined, Infinity]) await refuse("image", size, MSG_BAD_START);
  await refuse("image", 0, MSG_EMPTY_FILE);
  await refuse("image", -5, MSG_EMPTY_FILE);
  await refuse("image", MEDIA_LIMITS.imageBytes + 1, MSG_IMAGE_TOO_BIG);
  await refuse("video", MEDIA_LIMITS.videoBytes + 1, MSG_VIDEO_TOO_BIG);
  assert.deepEqual(await intentsOf(owner), []);
  await start(owner, "image", MEDIA_LIMITS.imageBytes);
  await start(owner, "video", MEDIA_LIMITS.videoBytes);
});

test("direct upload: storage that cannot take uploads from a browser says so and reserves nothing", async () => {
  const owner = await newUser();
  const local = createLocalStorage("/tmp/fancyqr-never-used");
  assert.equal(canUploadDirectly(local), false);
  assert.equal(canUploadDirectly(storage), true);
  assert.deepEqual(await startDirectUpload(db, local, owner, { kind: "image", size: 10 }), { ok: false, error: MSG_NOT_DIRECT });
  assert.deepEqual(await intentsOf(owner), []);
});

test("direct upload: unfinished uploads count against the account's space together with its files", async () => {
  const owner = await newUser();
  await start(owner, "video", 50 * MB);
  await start(owner, "video", 50 * MB);
  await start(owner, "video", 50 * MB);
  assert.deepEqual(await startDirectUpload(db, storage, owner, { kind: "image", size: 1 }), { ok: false, error: MSG_NO_SPACE });
  assert.equal((await intentsOf(owner)).length, 3);
  // A stored file takes space the same way.
  const other = await newUser();
  for (let i = 0; i < 2; i++) assert.ok((await registerMedia(db, other, { id: crypto.randomUUID(), mime: "video/mp4", bytes: 50 * MB, storageKey: `k-${other}-${i}` })).ok);
  await start(other, "video", 50 * MB);
  assert.deepEqual(await startDirectUpload(db, storage, other, { kind: "image", size: 1 }), { ok: false, error: MSG_NO_SPACE });
});

test("direct upload: twelve uploads started at the same moment can never reserve more than the account holds", async () => {
  const owner = await newUser();
  const results = await Promise.all(Array.from({ length: 12 }, () => startDirectUpload(db, storage, owner, { kind: "video", size: 50 * MB })));
  assert.equal(results.filter((r) => r.ok).length, 3);
  assert.equal(results.filter((r) => !r.ok && r.error === MSG_NO_SPACE).length, 9);
  assert.equal((await intentsOf(owner)).length, 3);
});

test("direct upload: an account can only have a limited number unfinished at once", async () => {
  const owner = await newUser();
  for (let i = 0; i < MAX_PENDING_UPLOADS; i++) await start(owner, "image", 1000);
  assert.deepEqual(await startDirectUpload(db, storage, owner, { kind: "image", size: 1000 }), { ok: false, error: MSG_TOO_MANY_PENDING });
  const burst = await Promise.all(Array.from({ length: 6 }, () => startDirectUpload(db, storage, owner, { kind: "image", size: 1000 })));
  assert.equal(burst.filter((r) => r.ok).length, 0);
  assert.equal((await intentsOf(owner)).length, MAX_PENDING_UPLOADS);
});

test("direct upload: an expired reservation frees its room, is cleared with its staged file, and cannot be finished", async () => {
  const owner = await newUser();
  const t0 = now();
  const stale = await start(owner, "video", 50 * MB, t0);
  await start(owner, "video", 50 * MB, t0);
  await start(owner, "video", 50 * MB, t0);
  assert.equal(await send(stale, new Uint8Array(50 * MB)), 200);
  assert.equal(stagedKeys().length, 1);
  const later = t0 + INTENT_TTL_SEC + 5;
  const fresh = await startDirectUpload(db, storage, owner, { kind: "video", size: 50 * MB }, later);
  assert.ok(fresh.ok, "the old reservations no longer count");
  assert.equal((await intentsOf(owner)).length, 1, "only the new one is left");
  assert.deepEqual(stagedKeys(), [], "the old staged file was removed");
  assert.deepEqual(await finishDirectUpload(db, storage, owner, stale.uploadId, later), { ok: false, error: MSG_UPLOAD_GONE });
});

test("direct upload: finishing an expired upload that was never swept is refused and cleaned up", async () => {
  const owner = await newUser();
  const t0 = now();
  const data = await png(30, 30);
  const t = await start(owner, "image", data.length, t0);
  await send(t, data);
  const r = await finishDirectUpload(db, storage, owner, t.uploadId, t0 + INTENT_TTL_SEC + 1);
  assert.deepEqual(r, { ok: false, error: MSG_UPLOAD_GONE });
  assert.deepEqual(await mediaOf(owner), []);
  assert.deepEqual(stagedKeys(), []);
  assert.deepEqual(await intentsOf(owner), []);
});

test("direct upload: the sweep removes only this owner's expired reservations", async () => {
  const a = await newUser();
  const b = await newUser();
  const t0 = now();
  await start(a, "image", 1000, t0);
  await start(b, "image", 1000, t0);
  assert.equal(await sweepExpiredUploads(db, storage, a, t0 + INTENT_TTL_SEC + 1), 1);
  assert.equal((await intentsOf(a)).length, 0);
  assert.equal((await intentsOf(b)).length, 1);
  assert.equal(await sweepExpiredUploads(db, storage, a, t0 + INTENT_TTL_SEC + 1), 0);
});

test("direct upload: finishing before the file arrived, or with a different size, is refused and leaves nothing behind", async () => {
  const owner = await newUser();
  const t1 = await start(owner, "image", 500);
  assert.deepEqual(await finishDirectUpload(db, storage, owner, t1.uploadId), { ok: false, error: MSG_UPLOAD_INCOMPLETE });
  const t2 = await start(owner, "image", 500);
  fake.objects.set(`up-${t2.uploadId}`, { data: Buffer.alloc(499, 1), contentType: null }); // a storage that let a wrong size through
  assert.deepEqual(await finishDirectUpload(db, storage, owner, t2.uploadId), { ok: false, error: MSG_UPLOAD_INCOMPLETE });
  assert.deepEqual(stagedKeys(), []);
  assert.deepEqual(await intentsOf(owner), []);
  assert.deepEqual(await mediaOf(owner), []);
  const t3 = await start(owner, "image", 500);
  fake.objects.set(`up-${t3.uploadId}`, { data: Buffer.alloc(501, 1), contentType: null });
  assert.deepEqual(await finishDirectUpload(db, storage, owner, t3.uploadId), { ok: false, error: MSG_UPLOAD_INCOMPLETE });
  assert.deepEqual(stagedKeys(), []);
});

test("direct upload: the size is checked twice, by the storage's answer and by what is actually read", async () => {
  const owner = await newUser();
  const data = await png(40, 40);
  // The storage says the right size but the file read back is shorter: only the reading catches it.
  const t1 = await start(owner, "image", data.length);
  fake.objects.set(`up-${t1.uploadId}`, { data: Buffer.from(data.subarray(0, data.length - 3)), contentType: null });
  const lyingStat: Storage = { ...storage, stat: async (key) => ((await storage.stat(key)) ? { size: data.length } : null) };
  assert.deepEqual(await finishDirectUpload(db, lyingStat, owner, t1.uploadId), { ok: false, error: MSG_UPLOAD_INCOMPLETE });
  // The file is right but the storage reports another size: only the answer catches it.
  const t2 = await start(owner, "image", data.length);
  assert.equal(await send(t2, data), 200);
  const wrongStat: Storage = { ...storage, stat: async (key) => ((await storage.stat(key)) ? { size: data.length + 1 } : null) };
  assert.deepEqual(await finishDirectUpload(db, wrongStat, owner, t2.uploadId), { ok: false, error: MSG_UPLOAD_INCOMPLETE });
  assert.deepEqual(await mediaOf(owner), []);
  assert.deepEqual(stagedKeys(), []);
});

test("direct upload: a file that is not what it said is refused by its real bytes, and nothing is kept", async () => {
  const owner = await newUser();
  const html = new TextEncoder().encode("<script>alert(1)</script>".padEnd(400, " "));
  const asImage = await whole("image", owner, html);
  assert.equal(asImage.finished.ok, false);
  const asVideo = await whole("video", owner, await png(20, 20));
  assert.deepEqual(asVideo.finished, { ok: false, error: MSG_VIDEO_TYPE });
  const pictureAsVideoKind = await whole("image", owner, mp4());
  assert.equal(pictureAsVideoKind.finished.ok, false);
  assert.deepEqual(await mediaOf(owner), []);
  assert.deepEqual(stagedKeys(), []);
  assert.deepEqual(await intentsOf(owner), []);
});

test("direct upload: only the owner can finish, a stranger learns nothing, and the owner can still finish afterwards", async () => {
  const owner = await newUser();
  const stranger = await newUser();
  const data = await png(25, 25);
  const t = await start(owner, "image", data.length);
  await send(t, data);
  assert.deepEqual(await finishDirectUpload(db, storage, stranger, t.uploadId), { ok: false, error: MSG_UPLOAD_GONE });
  assert.equal((await intentsOf(owner)).length, 1, "the reservation was not touched");
  assert.equal(stagedKeys().length, 1, "the staged file was not touched");
  assert.deepEqual(await mediaOf(stranger), []);
  assert.ok((await finishDirectUpload(db, storage, owner, t.uploadId)).ok);
});

test("direct upload: an upload can be finished only once, even when finished many times at the same moment", async () => {
  const owner = await newUser();
  const data = await jpeg(60, 40);
  const t = await start(owner, "image", data.length);
  await send(t, data);
  const results = await Promise.all(Array.from({ length: 6 }, () => finishDirectUpload(db, storage, owner, t.uploadId)));
  assert.equal(results.filter((r) => r.ok).length, 1);
  assert.equal(results.filter((r) => !r.ok && r.error === MSG_UPLOAD_GONE).length, 5);
  assert.equal((await mediaOf(owner)).length, 1);
  assert.deepEqual(await finishDirectUpload(db, storage, owner, t.uploadId), { ok: false, error: MSG_UPLOAD_GONE });
});

test("direct upload: addresses that are not upload ids are refused", async () => {
  const owner = await newUser();
  for (const id of ["", "x", "../x", "up-0000", null, undefined, 5, "0a1b2c3d-0000-4000-8000-000000000001"]) {
    assert.deepEqual(await finishDirectUpload(db, storage, owner, id), { ok: false, error: MSG_UPLOAD_GONE }, String(id));
  }
});

test("direct upload: if the account filled up meanwhile, finishing is refused and nothing is kept", async () => {
  const owner = await newUser();
  const data = await jpeg(50, 50);
  const t = await start(owner, "image", data.length);
  await send(t, data);
  for (let i = 0; i < 3; i++) {
    const r = await registerMedia(db, owner, { id: crypto.randomUUID(), mime: "video/mp4", bytes: i < 2 ? 50 * MB : 50 * MB - 5, storageKey: `fill-${owner}-${i}` });
    assert.ok(r.ok);
  }
  assert.deepEqual(await finishDirectUpload(db, storage, owner, t.uploadId), { ok: false, error: MSG_NO_SPACE });
  assert.equal((await mediaOf(owner)).length, 3);
  assert.deepEqual(stagedKeys(), []);
  assert.deepEqual(await intentsOf(owner), []);
});

test("direct upload: if the final file cannot be written, no row is left pointing at nothing", async () => {
  const owner = await newUser();
  const data = await png(40, 40);
  const t = await start(owner, "image", data.length);
  await send(t, data);
  const broken: Storage = { ...storage, put: async () => { throw new Error("bucket unavailable"); } };
  assert.deepEqual(await finishDirectUpload(db, broken, owner, t.uploadId), { ok: false, error: MSG_STORE_FAILED });
  assert.deepEqual(await mediaOf(owner), []);
  assert.deepEqual(stagedKeys(), []);
});

test("direct upload: a storage failure while reading the staged file is a clear message, never a thrown error, and the staged file is still removed", async () => {
  const owner = await newUser();
  const data = await png(40, 40);
  const t = await start(owner, "image", data.length);
  await send(t, data);
  const flaky: Storage = { ...storage, stat: async () => { throw new Error("HTTP 503"); } };
  assert.deepEqual(await finishDirectUpload(db, flaky, owner, t.uploadId), { ok: false, error: MSG_FINISH_FAILED });
  assert.deepEqual(stagedKeys(), []);
  assert.deepEqual(await mediaOf(owner), []);
});

test("direct upload: if the signed address cannot be made, the reservation is given back", async () => {
  const owner = await newUser();
  const broken: Storage = { ...storage, presignUpload: async () => { throw new Error("no signer"); } };
  assert.deepEqual(await startDirectUpload(db, broken, owner, { kind: "image", size: 1000 }), { ok: false, error: MSG_STORE_FAILED });
  assert.deepEqual(await intentsOf(owner), []);
});

test("direct upload: when the final write fails, the reason is logged for the operator and never shown to the person", async () => {
  const owner = await newUser();
  const data = await png(40, 40);
  const t = await start(owner, "image", data.length);
  await send(t, data);
  const cause = Object.assign(new Error("Connect Timeout Error (attempted address: bucket.example:443, timeout: 10000ms)"), { code: "UND_ERR_CONNECT_TIMEOUT" });
  const broken: Storage = { ...storage, put: async () => { throw new TypeError("fetch failed", { cause }); } };
  const logged = mock.method(console, "error", () => undefined);
  try {
    assert.deepEqual(await finishDirectUpload(db, broken, owner, t.uploadId), { ok: false, error: MSG_STORE_FAILED });
    assert.equal(logged.mock.callCount(), 1);
    const line = logged.mock.calls[0].arguments.join(" ");
    assert.match(line, /could not be stored/);
    assert.match(line, /fetch failed/);
    assert.match(line, /UND_ERR_CONNECT_TIMEOUT/);
    assert.match(line, /Connect Timeout Error/);
  } finally {
    logged.mock.restore();
  }
});

test("direct upload: when the signed address cannot be made, the reason is logged", async () => {
  const owner = await newUser();
  const broken: Storage = { ...storage, presignUpload: async () => { throw new Error("no signer"); } };
  const logged = mock.method(console, "error", () => undefined);
  try {
    assert.deepEqual(await startDirectUpload(db, broken, owner, { kind: "image", size: 1000 }), { ok: false, error: MSG_STORE_FAILED });
    assert.equal(logged.mock.callCount(), 1);
    assert.match(logged.mock.calls[0].arguments.join(" "), /no signer/);
  } finally {
    logged.mock.restore();
  }
});

test("whyStorageFailed: names the error, code and cause; never a stack; bounded; unknown values are not echoed", () => {
  const cause = Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });
  assert.equal(whyStorageFailed(new Error("Storage write failed (HTTP 503).")), "Storage write failed (HTTP 503).");
  assert.equal(whyStorageFailed(new TypeError("fetch failed", { cause })), "fetch failed | ECONNRESET | socket hang up");
  const text = whyStorageFailed(Object.assign(new Error("x".repeat(1000)), { stack: "STACK-LINE-1\n  at secret.ts:1" }));
  assert.equal(text.length, 300);
  assert.ok(!text.includes("STACK-LINE-1"));
  assert.equal(whyStorageFailed("https://host/key?X-Amz-Signature=abc"), "unknown error");
  assert.equal(whyStorageFailed(undefined), "unknown error");
});

test("direct upload: deleting an account removes its reservations", async () => {
  const owner = await newUser();
  await start(owner, "image", 1000);
  await db.delete(users).where(eq(users.id, owner));
  assert.equal((await db.select({ n: count() }).from(uploadIntents).where(eq(uploadIntents.ownerId, owner)))[0].n, 0);
});
