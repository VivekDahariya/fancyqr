import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { surprises, users } from "../../db/schema.ts";
import { newId } from "../auth/tokens.ts";
import { createSurprise, deleteOwnedSurprise } from "./service.ts";
import {
  DRAWING_LENGTH,
  MSG_BAD_DRAWING,
  MSG_HAS_QR,
  MSG_NOT_FOUND,
  MSG_TAKEN,
  drawingDigest,
  isDrawingTaken,
  parseDrawing,
  setSurpriseDrawing,
} from "./drawing.ts";

let db: Db;
let cleanup: () => Promise<void>;

before(async () => {
  ({ db, cleanup } = await createTestDb());
});

after(async () => {
  await cleanup();
});

async function makeUser(email: string): Promise<string> {
  const id = newId();
  await db.insert(users).values({ id, email, passwordHash: "x" });
  return id;
}

async function makeSurprise(ownerId: string): Promise<string> {
  const r = await createSurprise(db, ownerId, { title: "Hi", textBody: "Surprise!", maxScans: 5, maxViewers: 3 });
  assert.equal(r.ok, true);
  if (!r.ok) throw new Error("setup failed");
  return r.value.id;
}

// A drawing made from a seed, so every test can have its own distinct one.
function drawingFrom(seed: number): string {
  let a = seed >>> 0;
  let out = "";
  for (let i = 0; i < DRAWING_LENGTH; i++) {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    out += String((a >>> 24) % 8);
  }
  return out;
}

async function rowOf(id: string) {
  const rows = await db.select().from(surprises).where(eq(surprises.id, id));
  return rows[0];
}

test("drawing: parseDrawing accepts exactly 4096 digits 0-7 and returns the same string", () => {
  for (const d of ["0".repeat(4096), "7".repeat(4096), drawingFrom(1)]) {
    const r = parseDrawing(d);
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.value, d);
  }
});

test("drawing: parseDrawing rejects wrong length, bad characters and non-strings", () => {
  const good = drawingFrom(2);
  const bad: unknown[] = [
    "",
    good.slice(1),
    good + "0",
    "8" + good.slice(1),
    "9".repeat(4096),
    "a" + good.slice(1),
    " " + good.slice(1),
    good.slice(0, 4095) + "\n",
    good.slice(0, 4095) + "٣", // an Arabic-Indic digit, not 0-7
    null,
    undefined,
    4096,
    {},
    [],
    Buffer.from(good),
  ];
  for (const b of bad) {
    const r = parseDrawing(b);
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, MSG_BAD_DRAWING);
  }
});

test("drawing: digest is 64 hex chars, stable, and changes when one cell changes", () => {
  const d = drawingFrom(3);
  const digest = drawingDigest(d);
  assert.match(digest, /^[0-9a-f]{64}$/);
  assert.equal(drawingDigest(d), digest);
  const flipped = (d[0] === "0" ? "1" : "0") + d.slice(1);
  assert.notEqual(drawingDigest(flipped), digest);
  const flippedLast = d.slice(0, 4095) + (d[4095] === "0" ? "1" : "0");
  assert.notEqual(drawingDigest(flippedLast), digest);
});

test("drawing: setSurpriseDrawing stores the drawing and its digest for the owner", async () => {
  const owner = await makeUser("set1@example.com");
  const id = await makeSurprise(owner);
  const d = drawingFrom(10);
  const r = await setSurpriseDrawing(db, owner, id, d);
  assert.equal(r.ok, true);
  const row = await rowOf(id);
  assert.equal(row.drawing, d);
  assert.equal(row.drawingDigest, drawingDigest(d));
});

test("drawing: isDrawingTaken is false before and true after, and rejects invalid input", async () => {
  const owner = await makeUser("taken1@example.com");
  const id = await makeSurprise(owner);
  const d = drawingFrom(20);
  assert.deepEqual(await isDrawingTaken(db, d), { ok: true, value: false });
  await setSurpriseDrawing(db, owner, id, d);
  assert.deepEqual(await isDrawingTaken(db, d), { ok: true, value: true });
  const other = drawingFrom(21);
  assert.deepEqual(await isDrawingTaken(db, other), { ok: true, value: false });
  const bad = await isDrawingTaken(db, "123");
  assert.equal(bad.ok, false);
});

test("drawing: a drawing used by one user is unavailable to another user, and nothing is stored for the loser", async () => {
  const a = await makeUser("a-taken@example.com");
  const b = await makeUser("b-taken@example.com");
  const sa = await makeSurprise(a);
  const sb = await makeSurprise(b);
  const d = drawingFrom(30);
  assert.equal((await setSurpriseDrawing(db, a, sa, d)).ok, true);
  const r = await setSurpriseDrawing(db, b, sb, d);
  assert.deepEqual(r, { ok: false, error: MSG_TAKEN });
  const row = await rowOf(sb);
  assert.equal(row.drawing, null);
  assert.equal(row.drawingDigest, null);
});

test("drawing: the same user cannot reuse one drawing on a second surprise either", async () => {
  const a = await makeUser("same-user@example.com");
  const s1 = await makeSurprise(a);
  const s2 = await makeSurprise(a);
  const d = drawingFrom(31);
  assert.equal((await setSurpriseDrawing(db, a, s1, d)).ok, true);
  assert.deepEqual(await setSurpriseDrawing(db, a, s2, d), { ok: false, error: MSG_TAKEN });
});

test("drawing: someone else's surprise and a missing id both answer 'not found' and change nothing", async () => {
  const a = await makeUser("owner-scope-a@example.com");
  const b = await makeUser("owner-scope-b@example.com");
  const sa = await makeSurprise(a);
  const d = drawingFrom(40);
  assert.deepEqual(await setSurpriseDrawing(db, b, sa, d), { ok: false, error: MSG_NOT_FOUND });
  assert.deepEqual(await setSurpriseDrawing(db, a, "no-such-id", d), { ok: false, error: MSG_NOT_FOUND });
  const row = await rowOf(sa);
  assert.equal(row.drawing, null);
  assert.deepEqual(await isDrawingTaken(db, d), { ok: true, value: false });
});

test("drawing: a surprise that already has a QR keeps it (even for a different drawing)", async () => {
  const a = await makeUser("has-qr@example.com");
  const s = await makeSurprise(a);
  const first = drawingFrom(50);
  const second = drawingFrom(51);
  assert.equal((await setSurpriseDrawing(db, a, s, first)).ok, true);
  assert.deepEqual(await setSurpriseDrawing(db, a, s, second), { ok: false, error: MSG_HAS_QR });
  assert.deepEqual(await setSurpriseDrawing(db, a, s, first), { ok: false, error: MSG_HAS_QR });
  const row = await rowOf(s);
  assert.equal(row.drawing, first);
  assert.equal(row.drawingDigest, drawingDigest(first));
  assert.deepEqual(await isDrawingTaken(db, second), { ok: true, value: false });
});

test("drawing: an invalid drawing is rejected before touching the database", async () => {
  const a = await makeUser("invalid-drawing@example.com");
  const s = await makeSurprise(a);
  for (const bad of ["", "0".repeat(4095), "9".repeat(4096), null, 5]) {
    assert.deepEqual(await setSurpriseDrawing(db, a, s, bad), { ok: false, error: MSG_BAD_DRAWING });
  }
  assert.equal((await rowOf(s)).drawing, null);
});

test("drawing: many surprises without a drawing coexist (NULL digests do not collide)", async () => {
  const a = await makeUser("nulls@example.com");
  const ids = [await makeSurprise(a), await makeSurprise(a), await makeSurprise(a)];
  for (const id of ids) assert.equal((await rowOf(id)).drawingDigest, null);
});

test("drawing: two owners submitting the same drawing at the same moment - exactly one wins", async () => {
  for (let round = 0; round < 10; round++) {
    const a = await makeUser(`race-a-${round}@example.com`);
    const b = await makeUser(`race-b-${round}@example.com`);
    const sa = await makeSurprise(a);
    const sb = await makeSurprise(b);
    const d = drawingFrom(1000 + round);
    const [ra, rb] = await Promise.all([setSurpriseDrawing(db, a, sa, d), setSurpriseDrawing(db, b, sb, d)]);
    const oks = [ra, rb].filter((r) => r.ok).length;
    assert.equal(oks, 1, `round ${round}`);
    const loser = ra.ok ? rb : ra;
    assert.deepEqual(loser, { ok: false, error: MSG_TAKEN });
    const holders = await db.select({ id: surprises.id }).from(surprises).where(eq(surprises.drawingDigest, drawingDigest(d)));
    assert.equal(holders.length, 1, `round ${round}`);
  }
});

test("drawing: deleting a surprise releases its drawing for someone else", async () => {
  const a = await makeUser("release-a@example.com");
  const b = await makeUser("release-b@example.com");
  const sa = await makeSurprise(a);
  const sb = await makeSurprise(b);
  const d = drawingFrom(60);
  assert.equal((await setSurpriseDrawing(db, a, sa, d)).ok, true);
  assert.equal((await setSurpriseDrawing(db, b, sb, d)).ok, false);
  assert.equal(await deleteOwnedSurprise(db, a, sa), true);
  assert.deepEqual(await isDrawingTaken(db, d), { ok: true, value: false });
  assert.equal((await setSurpriseDrawing(db, b, sb, d)).ok, true);
});
