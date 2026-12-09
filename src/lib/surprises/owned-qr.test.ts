import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { users } from "../../db/schema.ts";
import { newId } from "../auth/tokens.ts";
import { partsFromImage, qrImageFromParts } from "../pixelqr/codec.ts";
import { DRAWING_LENGTH, setSurpriseDrawing } from "./drawing.ts";
import { getOwnedQr } from "./owned-qr.ts";
import { viewSurpriseByQr } from "./qr-view.ts";
import { createSurprise } from "./service.ts";

let db: Db;
let cleanup: () => Promise<void>;

before(async () => {
  ({ db, cleanup } = await createTestDb());
});

after(async () => {
  await cleanup();
});

function drawingFrom(seed: number): string {
  let a = seed >>> 0;
  let out = "";
  for (let i = 0; i < DRAWING_LENGTH; i++) {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    out += String((a >>> 24) % 8);
  }
  return out;
}

async function makeUser(email: string): Promise<string> {
  const id = newId();
  await db.insert(users).values({ id, email, passwordHash: "x" });
  return id;
}

async function makeSurprise(ownerId: string, title = "Hello"): Promise<{ id: string; shareToken: string }> {
  const r = await createSurprise(db, ownerId, { title, textBody: "Surprise!", maxScans: 5, maxViewers: 3 });
  assert.equal(r.ok, true);
  if (!r.ok) throw new Error("setup failed");
  return r.value;
}

test("owned-qr: the owner gets title, token and a null drawing before drawing, the drawing after", async () => {
  const owner = await makeUser("oq-1@example.com");
  const s = await makeSurprise(owner, "My title");
  assert.deepEqual(await getOwnedQr(db, owner, s.id), {
    id: s.id,
    title: "My title",
    shareToken: s.shareToken,
    drawing: null,
  });
  const d = drawingFrom(1);
  assert.equal((await setSurpriseDrawing(db, owner, s.id, d)).ok, true);
  assert.deepEqual(await getOwnedQr(db, owner, s.id), {
    id: s.id,
    title: "My title",
    shareToken: s.shareToken,
    drawing: d,
  });
});

test("owned-qr: someone else's surprise and a missing id both give null", async () => {
  const a = await makeUser("oq-2a@example.com");
  const b = await makeUser("oq-2b@example.com");
  const s = await makeSurprise(a);
  await setSurpriseDrawing(db, a, s.id, drawingFrom(2));
  assert.equal(await getOwnedQr(db, b, s.id), null);
  assert.equal(await getOwnedQr(db, a, "no-such-id"), null);
});

test("owned-qr: the whole chain - save a drawing, build the image, scan the image, open the surprise", async () => {
  const owner = await makeUser("oq-3@example.com");
  const s = await makeSurprise(owner, "Chain");
  const d = drawingFrom(3);
  assert.equal((await setSurpriseDrawing(db, owner, s.id, d)).ok, true);

  // owner page: read what is stored and paint the QR image
  const stored = await getOwnedQr(db, owner, s.id);
  assert.ok(stored && stored.drawing);
  const image = qrImageFromParts(stored.drawing, stored.shareToken);
  assert.equal(image.ok, true);
  if (!image.ok) return;

  // viewer page: read the image pixels back and send token + drawing to the server
  const scanned = partsFromImage(image.value);
  assert.equal(scanned.ok, true);
  if (!scanned.ok) return;
  assert.equal(scanned.value.token, s.shareToken);
  assert.equal(scanned.value.drawing, d);

  const opened = await viewSurpriseByQr(db, scanned.value.token, scanned.value.drawing, "friend-device");
  assert.equal(opened.status, "ok");
  if (opened.status === "ok") assert.equal(opened.surprise.title, "Chain");

  // a different surprise's drawing painted with this token must not open it
  const wrong = qrImageFromParts(drawingFrom(4), s.shareToken);
  assert.equal(wrong.ok, true);
  if (!wrong.ok) return;
  const wrongParts = partsFromImage(wrong.value);
  assert.equal(wrongParts.ok, true);
  if (!wrongParts.ok) return;
  assert.deepEqual(
    await viewSurpriseByQr(db, wrongParts.value.token, wrongParts.value.drawing, "friend-device-2"),
    { status: "not_found" },
  );
});
