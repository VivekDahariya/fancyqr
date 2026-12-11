import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { media, users } from "../../db/schema.ts";
import { newId } from "../auth/tokens.ts";
import { setBackground } from "../deck/style.ts";
import { buildTemplate } from "../deck/templates.ts";
import type { Deck } from "../deck/types.ts";
import { registerMedia } from "../media/service.ts";
import { loadDeckForView } from "./content.ts";
import { createDeckSurprise, MSG_MEDIA_MISSING } from "./deck-service.ts";
import { updateDeckSurprise } from "./deck-update.ts";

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

async function upload(ownerId: string, kind: "image" | "video" = "image"): Promise<string> {
  const id = newId();
  const r = await registerMedia(db, ownerId, { id, mime: kind === "image" ? "image/png" : "video/mp4", bytes: 1000, storageKey: `k-${id}` });
  assert.ok(r.ok);
  return id;
}
const input = (deck: Deck) => ({ title: "T", maxScans: 5, maxScansPerDevice: 2, maxViewers: 3, allowDownload: false, deckJson: JSON.stringify(deck) });
const bgDeck = (mediaId: string): Deck => setBackground(buildTemplate("title-message")!, 0, { kind: "image", mediaId })!;
async function holder(id: string) {
  const [r] = await db.select().from(media).where(eq(media.id, id));
  return r.surpriseId;
}

test("background picture: saving claims the file for the new surprise, and the viewer gets it back in the deck", async () => {
  const p = await upload(owner);
  const r = await createDeckSurprise(db, owner, input(bgDeck(p)));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(await holder(p), r.value.id);
  const deck = await loadDeckForView(db, r.value.shareToken);
  assert.deepEqual(deck?.slides[0].background, { kind: "image", mediaId: p });
});

test("background picture: someone else's file, a missing file or a video cannot be the background, and nothing is claimed", async () => {
  const theirs = await upload(other);
  const video = await upload(owner, "video");
  const missing = newId();
  for (const id of [theirs, video, missing]) {
    const r = await createDeckSurprise(db, owner, input(bgDeck(id)));
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, MSG_MEDIA_MISSING);
  }
  assert.equal(await holder(theirs), null);
  assert.equal(await holder(video), null);
});

test("background picture: a file already used by another surprise cannot be claimed a second time", async () => {
  const p = await upload(owner);
  const first = await createDeckSurprise(db, owner, input(bgDeck(p)));
  assert.ok(first.ok);
  const second = await createDeckSurprise(db, owner, input(bgDeck(p)));
  assert.equal(second.ok, false);
  if (first.ok) assert.equal(await holder(p), first.value.id);
});

test("background picture: editing to another background releases the old file and claims the new one", async () => {
  const p1 = await upload(owner);
  const p2 = await upload(owner);
  const made = await createDeckSurprise(db, owner, input(bgDeck(p1)));
  assert.ok(made.ok);
  if (!made.ok) return;
  const r = await updateDeckSurprise(db, owner, made.value.id, input(bgDeck(p2)));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.value.released, [p1]);
  assert.equal(await holder(p1), null);
  assert.equal(await holder(p2), made.value.id);
});

test("background picture: editing back to a plain color releases the picture", async () => {
  const p = await upload(owner);
  const made = await createDeckSurprise(db, owner, input(bgDeck(p)));
  assert.ok(made.ok);
  if (!made.ok) return;
  const r = await updateDeckSurprise(db, owner, made.value.id, input(buildTemplate("title-message")!));
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual(r.value.released, [p]);
  assert.equal(await holder(p), null);
});

test("background picture: someone else cannot swap their file into the owner's surprise", async () => {
  const mine = await upload(owner);
  const theirs = await upload(other);
  const made = await createDeckSurprise(db, owner, input(bgDeck(mine)));
  assert.ok(made.ok);
  if (!made.ok) return;
  const r = await updateDeckSurprise(db, owner, made.value.id, input(bgDeck(theirs)));
  assert.equal(r.ok, false);
  assert.equal(await holder(mine), made.value.id, "nothing was released by the refused edit");
  assert.equal(await holder(theirs), null);
});
