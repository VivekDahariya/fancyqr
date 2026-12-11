import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { surprises, users, viewers } from "../../db/schema.ts";
import { isShareToken, newId } from "../auth/tokens.ts";
import { buildTemplate } from "../deck/templates.ts";
import { partsFromImage, qrImageFromParts } from "../pixelqr/codec.ts";
import { createDeckSurprise } from "./deck-service.ts";
import { DRAWING_LENGTH, MSG_BAD_DRAWING, MSG_NOT_FOUND, MSG_TAKEN, setSurpriseDrawing } from "./drawing.ts";
import { viewSurpriseByQr } from "./qr-view.ts";
import { MSG_NO_QR, replaceSurpriseQr } from "./qr-replace.ts";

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
let seed = 5000;
async function make(ownerId: string, withDrawing = true) {
  const r = await createDeckSurprise(db, ownerId, { title: "T", maxScans: 5, maxScansPerDevice: 2, maxViewers: 3, allowDownload: true, deckJson: JSON.stringify(buildTemplate("title-message")) });
  assert.ok(r.ok);
  if (!r.ok) throw new Error("setup");
  const drawing = withDrawing ? drawingFrom(seed++) : null;
  if (drawing) assert.ok((await setSurpriseDrawing(db, ownerId, r.value.id, drawing)).ok);
  return { id: r.value.id, token: r.value.shareToken, drawing: drawing as string };
}
async function row(id: string) { const [r] = await db.select().from(surprises).where(eq(surprises.id, id)); return r; }
async function devices(id: string) { return (await db.select().from(viewers).where(eq(viewers.surpriseId, id))).length; }
const open = (token: string, drawing: string, dev: string) => viewSurpriseByQr(db, token, drawing, dev);

test("replace QR: a new token and a new drawing; the old image stops working at once, the new one opens it", async () => {
  const s = await make(owner);
  assert.equal((await open(s.token, s.drawing, "d1")).status, "ok");
  const fresh = drawingFrom(seed++);
  const r = await replaceSurpriseQr(db, owner, s.id, fresh);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.ok(isShareToken(r.value.shareToken));
  assert.notEqual(r.value.shareToken, s.token);
  const now = await row(s.id);
  assert.equal(now.shareToken, r.value.shareToken);
  assert.equal(now.drawing, fresh);
  assert.deepEqual(await open(s.token, s.drawing, "d2"), { status: "not_found" }, "old token + old drawing");
  assert.deepEqual(await open(s.token, fresh, "d2"), { status: "not_found" }, "old token + new drawing");
  assert.deepEqual(await open(r.value.shareToken, s.drawing, "d2"), { status: "not_found" }, "new token + old drawing");
  assert.equal((await open(r.value.shareToken, fresh, "d2")).status, "ok");
});

test("replace QR: the new QR image scans back to the new token and drawing", async () => {
  const s = await make(owner);
  const fresh = drawingFrom(seed++);
  const r = await replaceSurpriseQr(db, owner, s.id, fresh);
  assert.ok(r.ok);
  if (!r.ok) return;
  const image = qrImageFromParts(fresh, r.value.shareToken);
  assert.ok(image.ok);
  if (!image.ok) return;
  const parts = partsFromImage(image.value);
  assert.ok(parts.ok);
  if (parts.ok) assert.equal((await open(parts.value.token, parts.value.drawing, "friend")).status, "ok");
});

test("replace QR: views and devices start again; content, limits, owner and revoked flag are untouched", async () => {
  const s = await make(owner);
  for (const d of ["a", "b"]) assert.equal((await open(s.token, s.drawing, d)).status, "ok");
  await db.update(surprises).set({ revoked: true }).where(eq(surprises.id, s.id));
  const before = await row(s.id);
  assert.equal(before.scansUsed, 2);
  assert.equal(await devices(s.id), 2);
  assert.ok((await replaceSurpriseQr(db, owner, s.id, drawingFrom(seed++))).ok);
  const now = await row(s.id);
  assert.equal(now.scansUsed, 0);
  assert.equal(await devices(s.id), 0);
  for (const k of ["id", "ownerId", "title", "content", "maxScans", "maxViewers", "maxScansPerDevice", "allowDownload", "revoked", "createdAt"] as const) {
    assert.deepEqual(now[k], before[k], k);
  }
  assert.equal(now.revoked, true, "replacing the QR does not bring a revoked surprise back");
});

test("replace QR: a device that used up its views on the old QR can use the new one", async () => {
  const s = await make(owner);
  assert.equal((await open(s.token, s.drawing, "d1")).status, "ok");
  assert.equal((await open(s.token, s.drawing, "d1")).status, "ok");
  assert.equal((await open(s.token, s.drawing, "d1")).status, "device_limit_reached");
  const fresh = drawingFrom(seed++);
  const r = await replaceSurpriseQr(db, owner, s.id, fresh);
  assert.ok(r.ok);
  if (r.ok) assert.equal((await open(r.value.shareToken, fresh, "d1")).status, "ok");
});

test("replace QR: the old drawing is free for anyone to use again", async () => {
  const s = await make(owner);
  assert.ok((await replaceSurpriseQr(db, owner, s.id, drawingFrom(seed++))).ok);
  const t = await make(other, false);
  assert.ok((await setSurpriseDrawing(db, other, t.id, s.drawing)).ok);
});

test("replace QR: a drawing that another surprise uses is refused and NOTHING changes - the old QR keeps working", async () => {
  const a = await make(owner);
  const b = await make(other);
  assert.equal((await open(a.token, a.drawing, "d1")).status, "ok");
  assert.equal((await open(a.token, a.drawing, "d2")).status, "ok");
  const before = await row(a.id);
  assert.deepEqual(await replaceSurpriseQr(db, owner, a.id, b.drawing), { ok: false, error: MSG_TAKEN });
  assert.deepEqual(await row(a.id), before, "token, drawing and count are as they were");
  assert.equal(await devices(a.id), 2, "devices were not cleared");
  assert.equal((await open(a.token, a.drawing, "d1")).status, "ok", "the old QR still works");
});

test("replace QR: a bad drawing, a missing or foreign surprise, odd ids and a surprise without a QR are refused untouched", async () => {
  const s = await make(owner);
  const none = await make(owner, false);
  const before = await row(s.id);
  const good = drawingFrom(seed++);
  for (const bad of ["", "0".repeat(4095), "0".repeat(4097), "8".repeat(4096), "a".repeat(4096), 5, null, undefined]) {
    assert.deepEqual(await replaceSurpriseQr(db, owner, s.id, bad), { ok: false, error: MSG_BAD_DRAWING }, String(bad).slice(0, 12));
  }
  assert.deepEqual(await replaceSurpriseQr(db, other, s.id, good), { ok: false, error: MSG_NOT_FOUND }, "someone else's");
  for (const id of ["no-such-id", "", "x".repeat(65), 7, null, undefined]) assert.deepEqual(await replaceSurpriseQr(db, owner, id, good), { ok: false, error: MSG_NOT_FOUND }, String(id));
  assert.deepEqual(await replaceSurpriseQr(db, owner, none.id, good), { ok: false, error: MSG_NO_QR });
  assert.deepEqual(await row(s.id), before);
  assert.equal((await row(none.id)).drawing, null, "no drawing was given to a surprise that had none");
});

test("replace QR: replacing with the very same drawing still makes a new secret, so the old image is dead", async () => {
  const s = await make(owner);
  const r = await replaceSurpriseQr(db, owner, s.id, s.drawing);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.notEqual(r.value.shareToken, s.token);
  assert.deepEqual(await open(s.token, s.drawing, "d"), { status: "not_found" });
  assert.equal((await open(r.value.shareToken, s.drawing, "d")).status, "ok");
});

test("replace QR: two replacements racing with the same drawing - exactly one wins", async () => {
  const a = await make(owner);
  const b = await make(other);
  const same = drawingFrom(seed++);
  const [ra, rb] = await Promise.all([replaceSurpriseQr(db, owner, a.id, same), replaceSurpriseQr(db, other, b.id, same)]);
  assert.equal([ra, rb].filter((r) => r.ok).length, 1);
  const loser = ra.ok ? b : a;
  assert.equal((await row(loser.id)).shareToken, loser.token, "the loser kept its QR");
  assert.equal((await open(loser.token, loser.drawing, "d")).status, "ok");
});

test("replace QR: someone else's surprise that has no QR yet looks exactly like a missing one", async () => {
  const theirs = await make(other, false);
  assert.deepEqual(await replaceSurpriseQr(db, owner, theirs.id, drawingFrom(seed++)), { ok: false, error: MSG_NOT_FOUND });
});
