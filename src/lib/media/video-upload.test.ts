import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { media, users } from "../../db/schema.ts";
import { newId } from "../auth/tokens.ts";
import { buildTemplate } from "../deck/templates.ts";
import type { Deck } from "../deck/types.ts";
import { createDeckSurprise } from "../surprises/deck-service.ts";
import { createLocalStorage } from "../storage/local.ts";
import type { Storage } from "../storage/types.ts";
import { MEDIA_LIMITS } from "./config.ts";
import { MSG_STORE_FAILED } from "./messages.ts";
import { MSG_NO_SPACE, ownerMediaBytes, registerMedia } from "./service.ts";
import { VIDEO_SECRET, hasText, mp4, webm } from "./test-videos.ts";
import { MSG_VIDEO_CODEC, MSG_VIDEO_TYPE } from "./video-messages.ts";
import { uploadVideo } from "./video-upload.ts";

let db: Db;
let cleanup: () => Promise<void>;
let dir: string;
let storage: Storage;

before(async () => {
  ({ db, cleanup } = await createTestDb());
  dir = await mkdtemp(join(tmpdir(), "fancyqr-video-"));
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
  const r = await uploadVideo(db, storage, owner, data ?? mp4());
  assert.ok(r.ok, !r.ok ? r.error : "");
  return r.value;
}

test("video upload: an MP4 is stored cleaned, recorded for its owner, and sized correctly", async () => {
  const owner = await newUser();
  const original = mp4({ notes: true });
  assert.ok(hasText(original, VIDEO_SECRET));
  const r = await upload(owner, original);
  assert.equal(r.kind, "video");
  assert.equal(r.mime, "video/mp4");
  const row = await rowOf(r.id);
  assert.equal(row.ownerId, owner);
  assert.equal(row.kind, "video");
  assert.equal(row.surpriseId, null);
  assert.equal(row.mime, "video/mp4");
  assert.ok(row.storageKey.endsWith(".mp4"));
  const stored = new Uint8Array(await readFile(join(dir, row.storageKey)));
  assert.equal(stored.length, row.bytes);
  assert.equal(row.bytes, r.bytes);
  assert.equal(hasText(stored, VIDEO_SECRET), false, "the stored file carries none of the notes");
});

test("video upload: a WebM is stored with its own type and extension", async () => {
  const owner = await newUser();
  const r = await upload(owner, webm({ notes: true, segmentSize: "exact" }));
  assert.equal(r.mime, "video/webm");
  const row = await rowOf(r.id);
  assert.ok(row.storageKey.endsWith(".webm"));
  assert.equal(hasText(new Uint8Array(await readFile(join(dir, row.storageKey))), VIDEO_SECRET), false);
});

test("video upload: a refused file leaves no row and no file", async () => {
  const owner = await newUser();
  const before = (await files()).length;
  for (const [bad, message] of [[new TextEncoder().encode("<script>alert(1)</script>"), MSG_VIDEO_TYPE], [mp4({ codec: "hvc1" }), MSG_VIDEO_CODEC]] as const) {
    const r = await uploadVideo(db, storage, owner, bad);
    assert.deepEqual(r, { ok: false, error: message });
  }
  assert.equal(await ownerMediaBytes(db, owner), 0);
  assert.equal((await files()).length, before);
});

test("video upload: when storing the file fails, the recorded row is taken back", async () => {
  const owner = await newUser();
  const broken: Storage = { ...storage, put: async () => { throw new Error("disk full"); } };
  const r = await uploadVideo(db, broken, owner, mp4());
  assert.deepEqual(r, { ok: false, error: MSG_STORE_FAILED });
  assert.equal(await ownerMediaBytes(db, owner), 0, "no space is held for a file that is not there");
});

test("video upload: the account's space limit is enforced", async () => {
  const owner = await newUser();
  const video = mp4();
  const filler = await registerMedia(db, owner, { id: "00000000-0000-4000-8000-000000000099", mime: "video/mp4", bytes: MEDIA_LIMITS.videoBytes, storageKey: "filler-1.mp4" });
  assert.ok(filler.ok);
  for (let i = 0; i < 2; i++) assert.ok((await registerMedia(db, owner, { id: `00000000-0000-4000-8000-00000000008${i}`, mime: "video/mp4", bytes: MEDIA_LIMITS.videoBytes, storageKey: `filler-${i + 2}.mp4` })).ok);
  const room = MEDIA_LIMITS.accountBytes - (await ownerMediaBytes(db, owner));
  assert.ok(room < video.length, "set up: less room is left than the video needs");
  const before = (await files()).length;
  const r = await uploadVideo(db, storage, owner, video);
  assert.deepEqual(r, { ok: false, error: MSG_NO_SPACE });
  assert.equal((await files()).length, before, "nothing was written");
});

test("video upload: uploading again clears this owner's stale uploads, freeing their space", async () => {
  const owner = await newUser();
  const stale = await upload(owner);
  await db.update(media).set({ createdAt: new Date(0) }).where(eq(media.id, stale.id));
  const next = await upload(owner);
  assert.equal(await rowOf(stale.id), undefined);
  assert.equal(await ownerMediaBytes(db, owner), next.bytes);
});

test("video upload: a saved surprise claims its video, and at most two videos fit", async () => {
  const owner = await newUser();
  const a = await upload(owner);
  const b = await upload(owner);
  const c = await upload(owner);
  const deckWith = (...ids: string[]): Deck => {
    const deck = buildTemplate("title-message")!;
    ids.forEach((mediaId, i) => deck.slides[0].elements.push({ id: `vid${i}`, type: "video", mediaId, x: 0.1, y: 0.1, w: 0.3, h: 0.3, rotation: 0 }));
    return deck;
  };
  const input = (deck: Deck) => ({ title: "t", maxScans: 5, maxScansPerDevice: 2, maxViewers: 2, allowDownload: false, deckJson: JSON.stringify(deck) });
  const two = await createDeckSurprise(db, owner, input(deckWith(a.id, b.id)));
  assert.ok(two.ok);
  assert.equal((await rowOf(a.id)).surpriseId, two.ok ? two.value.id : null);
  assert.equal((await rowOf(b.id)).surpriseId, two.ok ? two.value.id : null);
  const three = await createDeckSurprise(db, owner, input(deckWith(c.id, a.id, b.id)));
  assert.equal(three.ok, false, "three videos are too many");
  assert.equal((await rowOf(c.id)).surpriseId, null, "the refused save claimed nothing");
});
