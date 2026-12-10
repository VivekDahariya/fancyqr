import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { surprises, users } from "../../db/schema.ts";
import { newId } from "../auth/tokens.ts";
import { buildTemplate } from "../deck/templates.ts";
import { loadDeckForView } from "./content.ts";
import { createDeckSurprise } from "./deck-service.ts";
import { setSurpriseDrawing } from "./drawing.ts";
import { viewSurpriseByQr } from "./qr-view.ts";

// The whole chain a real surprise takes: made in the editor, given its QR drawing, then opened the
// way the scanner opens it. A deck surprise has no plain message text, and this proves the existing
// viewing code copes with that.

let db: Db;
let cleanup: () => Promise<void>;
let owner: string;

before(async () => {
  ({ db, cleanup } = await createTestDb());
  owner = newId();
  await db.insert(users).values({ id: owner, email: "o@example.com", passwordHash: "x" });
});
after(async () => {
  await cleanup();
});

function drawing(seed: number): string {
  let s = seed;
  return Array.from({ length: 4096 }, () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return String(Math.floor((s / 2 ** 32) * 8));
  }).join("");
}

async function make(maxScans = 5) {
  const deck = buildTemplate("big-wish")!;
  const r = await createDeckSurprise(db, owner, {
    title: "Opened",
    maxScans,
    maxScansPerDevice: maxScans,
    maxViewers: 2,
    allowDownload: false,
    deckJson: JSON.stringify(deck),
  });
  assert.ok(r.ok);
  if (!r.ok) throw new Error("setup");
  const d = drawing(Math.floor(Math.random() * 1e9));
  const set = await setSurpriseDrawing(db, owner, r.value.id, d);
  assert.ok(set.ok, set.ok ? "" : set.error);
  return { ...r.value, deck, drawing: d };
}

test("deck-open: a surprise made in the editor opens with its QR and shows its deck", async () => {
  const s = await make();
  const view = await viewSurpriseByQr(db, s.shareToken, s.drawing, "viewer-key-1");
  assert.equal(view.status, "ok");
  if (view.status !== "ok") return;
  assert.equal(view.surprise.title, "Opened");
  assert.ok(view.surprise.textBody === null || view.surprise.textBody === undefined || view.surprise.textBody === "");
  assert.deepEqual(await loadDeckForView(db, s.shareToken), s.deck);
  const [row] = await db.select().from(surprises).where(eq(surprises.id, s.id));
  assert.equal(row.scansUsed, 1, "the view was counted");
});

test("deck-open: the limits chosen in the editor are enforced when opening", async () => {
  const s = await make(1);
  assert.equal((await viewSurpriseByQr(db, s.shareToken, s.drawing, "k1")).status, "ok");
  assert.equal((await viewSurpriseByQr(db, s.shareToken, s.drawing, "k1")).status, "limit_reached");
});

test("deck-open: the right token with the wrong drawing does not open it", async () => {
  const s = await make();
  const view = await viewSurpriseByQr(db, s.shareToken, drawing(42), "viewer-key-2");
  assert.equal(view.status, "not_found");
  const [row] = await db.select().from(surprises).where(eq(surprises.id, s.id));
  assert.equal(row.scansUsed, 0);
});
