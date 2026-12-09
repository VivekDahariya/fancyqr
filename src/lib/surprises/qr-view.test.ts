import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { surprises, users, viewers } from "../../db/schema.ts";
import { newId, newShareToken } from "../auth/tokens.ts";
import { DRAWING_LENGTH, drawingDigest, setSurpriseDrawing } from "./drawing.ts";
import { viewSurpriseByQr } from "./qr-view.ts";
import { createSurprise, revokeOwnedSurprise } from "./service.ts";

let db: Db;
let cleanup: () => Promise<void>;

before(async () => {
  ({ db, cleanup } = await createTestDb());
});

after(async () => {
  await cleanup();
});

const NOT_FOUND = { status: "not_found" } as const;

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

// A surprise that has a QR: returns everything a scanner would read from the image.
async function makeWithQr(
  ownerId: string,
  seed: number,
  overrides: Record<string, unknown> = {},
): Promise<{ id: string; token: string; drawing: string }> {
  const r = await createSurprise(db, ownerId, {
    title: "Hello",
    textBody: "Surprise!",
    maxScans: 5,
    maxViewers: 3,
    ...overrides,
  });
  assert.equal(r.ok, true);
  if (!r.ok) throw new Error("setup failed");
  const drawing = drawingFrom(seed);
  const set = await setSurpriseDrawing(db, ownerId, r.value.id, drawing);
  assert.equal(set.ok, true);
  return { id: r.value.id, token: r.value.shareToken, drawing };
}

async function stateOf(id: string) {
  const [row] = await db.select().from(surprises).where(eq(surprises.id, id));
  const v = await db.select().from(viewers).where(eq(viewers.surpriseId, id));
  return { scansUsed: row.scansUsed, viewerRows: v.length };
}

test("qr-view: the exact token and drawing open the surprise and use one view", async () => {
  const owner = await makeUser("qr-ok@example.com");
  const s = await makeWithQr(owner, 1);
  const r = await viewSurpriseByQr(db, s.token, s.drawing, "device-1");
  assert.equal(r.status, "ok");
  if (r.status === "ok") {
    assert.equal(r.surprise.title, "Hello");
    assert.equal(r.surprise.textBody, "Surprise!");
  }
  assert.deepEqual(await stateOf(s.id), { scansUsed: 1, viewerRows: 1 });
});

test("qr-view: the right token with a wrong drawing is refused and uses nothing", async () => {
  const owner = await makeUser("qr-wrong-drawing@example.com");
  const s = await makeWithQr(owner, 2);
  const oneCellOff = (s.drawing[0] === "0" ? "1" : "0") + s.drawing.slice(1);
  for (const wrong of [drawingFrom(999), oneCellOff, "0".repeat(DRAWING_LENGTH)]) {
    assert.deepEqual(await viewSurpriseByQr(db, s.token, wrong, "device-1"), NOT_FOUND);
  }
  assert.deepEqual(await stateOf(s.id), { scansUsed: 0, viewerRows: 0 });
});

test("qr-view: another surprise's drawing does not open this one, and a made-up token never opens anything", async () => {
  const owner = await makeUser("qr-cross@example.com");
  const a = await makeWithQr(owner, 3);
  const b = await makeWithQr(owner, 4);
  assert.deepEqual(await viewSurpriseByQr(db, a.token, b.drawing, "device-1"), NOT_FOUND);
  assert.deepEqual(await viewSurpriseByQr(db, b.token, a.drawing, "device-1"), NOT_FOUND);
  assert.deepEqual(await viewSurpriseByQr(db, newShareToken(), a.drawing, "device-1"), NOT_FOUND);
  assert.deepEqual(await stateOf(a.id), { scansUsed: 0, viewerRows: 0 });
  assert.deepEqual(await stateOf(b.id), { scansUsed: 0, viewerRows: 0 });
});

test("qr-view: malformed token or drawing is refused the same way", async () => {
  const owner = await makeUser("qr-malformed@example.com");
  const s = await makeWithQr(owner, 5);
  const badTokens: unknown[] = [null, undefined, 42, "", "short", s.token + "x", {}];
  for (const t of badTokens) assert.deepEqual(await viewSurpriseByQr(db, t, s.drawing, "d"), NOT_FOUND);
  const badDrawings: unknown[] = [null, undefined, "", s.drawing.slice(1), s.drawing + "0", "8".repeat(4096), 7, []];
  for (const d of badDrawings) assert.deepEqual(await viewSurpriseByQr(db, s.token, d, "d"), NOT_FOUND);
  assert.deepEqual(await stateOf(s.id), { scansUsed: 0, viewerRows: 0 });
});

test("qr-view: a surprise with no drawing yet cannot be opened by any drawing", async () => {
  const owner = await makeUser("qr-nodrawing@example.com");
  const r = await createSurprise(db, owner, { title: "t", textBody: "b", maxScans: 3, maxViewers: 2 });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  for (const d of ["0".repeat(DRAWING_LENGTH), drawingFrom(6)]) {
    assert.deepEqual(await viewSurpriseByQr(db, r.value.shareToken, d, "device-1"), NOT_FOUND);
  }
  assert.deepEqual(await stateOf(r.value.id), { scansUsed: 0, viewerRows: 0 });
});

test("qr-view: a revoked surprise answers exactly like a wrong QR", async () => {
  const owner = await makeUser("qr-revoked@example.com");
  const s = await makeWithQr(owner, 7);
  assert.equal(await revokeOwnedSurprise(db, owner, s.id), true);
  assert.deepEqual(await viewSurpriseByQr(db, s.token, s.drawing, "device-1"), NOT_FOUND);
  assert.deepEqual(await stateOf(s.id), { scansUsed: 0, viewerRows: 0 });
});

test("qr-view: a QR whose token was replaced no longer opens the surprise", async () => {
  const owner = await makeUser("qr-replaced@example.com");
  const s = await makeWithQr(owner, 8);
  assert.equal((await viewSurpriseByQr(db, s.token, s.drawing, "device-1")).status, "ok");
  // what replacing the QR does to the row: a new secret token and a new drawing together
  const newToken = newShareToken();
  const newDrawing = drawingFrom(9);
  await db
    .update(surprises)
    .set({ shareToken: newToken, drawing: newDrawing, drawingDigest: drawingDigest(newDrawing) })
    .where(eq(surprises.id, s.id));
  assert.deepEqual(await viewSurpriseByQr(db, s.token, s.drawing, "device-1"), NOT_FOUND);
  assert.deepEqual(await viewSurpriseByQr(db, s.token, newDrawing, "device-1"), NOT_FOUND);
  assert.deepEqual(await viewSurpriseByQr(db, newToken, s.drawing, "device-1"), NOT_FOUND);
  assert.equal((await viewSurpriseByQr(db, newToken, newDrawing, "device-1")).status, "ok");
});

test("qr-view: the view limits still apply after a correct QR (total, devices, per device)", async () => {
  const owner = await makeUser("qr-limits@example.com");

  const total = await makeWithQr(owner, 10, { maxScans: 2, maxViewers: 5 });
  assert.equal((await viewSurpriseByQr(db, total.token, total.drawing, "d1")).status, "ok");
  assert.equal((await viewSurpriseByQr(db, total.token, total.drawing, "d2")).status, "ok");
  assert.equal((await viewSurpriseByQr(db, total.token, total.drawing, "d3")).status, "limit_reached");

  const devices = await makeWithQr(owner, 11, { maxScans: 5, maxViewers: 1 });
  assert.equal((await viewSurpriseByQr(db, devices.token, devices.drawing, "d1")).status, "ok");
  assert.equal((await viewSurpriseByQr(db, devices.token, devices.drawing, "d2")).status, "viewers_full");

  const perDevice = await makeWithQr(owner, 12, { maxScans: 5, maxViewers: 3, maxScansPerDevice: 1 });
  assert.equal((await viewSurpriseByQr(db, perDevice.token, perDevice.drawing, "d1")).status, "ok");
  assert.equal((await viewSurpriseByQr(db, perDevice.token, perDevice.drawing, "d1")).status, "device_limit_reached");
  assert.deepEqual(await stateOf(perDevice.id), { scansUsed: 1, viewerRows: 1 });
});

test("qr-view: wrong-QR attempts never burn views for the real QR", async () => {
  const owner = await makeUser("qr-nodrain@example.com");
  const s = await makeWithQr(owner, 13, { maxScans: 1, maxViewers: 1 });
  for (let i = 0; i < 20; i++) {
    assert.deepEqual(await viewSurpriseByQr(db, s.token, drawingFrom(5000 + i), `attacker-${i}`), NOT_FOUND);
  }
  assert.equal((await viewSurpriseByQr(db, s.token, s.drawing, "the-friend")).status, "ok");
});
