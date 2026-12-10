import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { count, eq } from "drizzle-orm";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { surprises, users } from "../../db/schema.ts";
import { isShareToken, newId } from "../auth/tokens.ts";
import { LIMITS } from "../deck/config.ts";
import { buildTemplate } from "../deck/templates.ts";
import type { Deck } from "../deck/types.ts";
import { emptyDeck } from "../deck/validate.ts";
import { loadDeckForView } from "./content.ts";
import { deckSurpriseInputFromForm } from "./deck-form.ts";
import { MSG_EMPTY_DECK, MSG_MEDIA_MISSING, createDeckSurprise, parseNewDeckSurprise } from "./deck-service.ts";
import { MAX_SCANS_LIMIT, MAX_VIEWERS_LIMIT, TITLE_MAX } from "./validation.ts";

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
after(async () => {
  await cleanup();
});

const deckOf = () => buildTemplate("title-message")!;
function input(over: Record<string, unknown> = {}, deck: unknown = deckOf()) {
  return {
    title: "For Asha",
    maxScans: 10,
    maxScansPerDevice: 3,
    maxViewers: 3,
    allowDownload: false,
    deckJson: typeof deck === "string" ? deck : JSON.stringify(deck),
    ...over,
  };
}
async function rowCount(): Promise<number> {
  const [r] = await db.select({ n: count() }).from(surprises);
  return r.n;
}

test("deck-service: a valid editor submission is stored whole, for the session owner", async () => {
  const deck = deckOf();
  const r = await createDeckSurprise(db, owner, input({}, deck));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.ok(isShareToken(r.value.shareToken));
  const [row] = await db.select().from(surprises).where(eq(surprises.id, r.value.id));
  assert.equal(row.ownerId, owner);
  assert.equal(row.title, "For Asha");
  assert.equal(row.textBody, null);
  assert.equal(row.mediaKind, "none");
  assert.equal(row.revoked, false);
  assert.equal(row.scansUsed, 0);
  assert.equal(row.maxScans, 10);
  assert.equal(row.maxScansPerDevice, 3);
  assert.equal(row.maxViewers, 3);
  assert.equal(row.allowDownload, false);
  assert.equal(row.drawing, null);
  assert.deepEqual(JSON.parse(row.content!), deck, "the stored document is the deck, field for field");
  assert.deepEqual(await loadDeckForView(db, r.value.shareToken), deck, "the viewer gets back exactly what was saved");
});

test("deck-service: the title is trimmed and the download choice is kept", async () => {
  const r = await createDeckSurprise(db, owner, input({ title: "  Padded  ", allowDownload: true }));
  assert.ok(r.ok);
  if (!r.ok) return;
  const [row] = await db.select().from(surprises).where(eq(surprises.id, r.value.id));
  assert.equal(row.title, "Padded");
  assert.equal(row.allowDownload, true);
});

test("deck-service: what is stored is the validator's clean copy, not the submitted text", async () => {
  const messy = JSON.stringify(deckOf(), null, 4);
  const r = await createDeckSurprise(db, owner, input({}, messy));
  assert.ok(r.ok);
  if (!r.ok) return;
  const [row] = await db.select().from(surprises).where(eq(surprises.id, r.value.id));
  assert.deepEqual(JSON.parse(row.content!), JSON.parse(messy));
  assert.ok(!row.content!.includes("\n") && !row.content!.includes("  "), "compact, no extra whitespace");
});

test("deck-service: bad titles are refused and nothing is stored", async () => {
  const before = await rowCount();
  for (const title of ["", "   ", "x".repeat(TITLE_MAX + 1), 5, null, undefined, {}, ["a"]]) {
    const r = await createDeckSurprise(db, owner, input({ title }));
    assert.equal(r.ok, false, String(title));
  }
  assert.equal(await rowCount(), before);
});

test("deck-service: the limits are whole numbers inside the allowed ranges", async () => {
  const before = await rowCount();
  const bad: Record<string, unknown>[] = [
    { maxScans: 0 }, { maxScans: -1 }, { maxScans: 1.5 }, { maxScans: MAX_SCANS_LIMIT + 1 }, { maxScans: Number.NaN }, { maxScans: "10" }, { maxScans: null },
    { maxViewers: 0 }, { maxViewers: MAX_VIEWERS_LIMIT + 1 }, { maxViewers: 2.5 }, { maxViewers: Number.NaN }, { maxViewers: undefined },
    { maxScansPerDevice: 0 }, { maxScansPerDevice: 11 }, { maxScansPerDevice: 1.5 }, { maxScansPerDevice: Number.NaN }, { maxScansPerDevice: undefined },
    { allowDownload: "on" }, { allowDownload: 1 }, { allowDownload: undefined },
  ];
  for (const o of bad) assert.equal((await createDeckSurprise(db, owner, input(o))).ok, false, JSON.stringify(o));
  assert.equal(await rowCount(), before);
  assert.ok((await createDeckSurprise(db, owner, input({ maxScans: MAX_SCANS_LIMIT, maxScansPerDevice: MAX_SCANS_LIMIT, maxViewers: MAX_VIEWERS_LIMIT }))).ok);
  assert.ok((await createDeckSurprise(db, owner, input({ maxScans: 1, maxScansPerDevice: 1, maxViewers: 1 }))).ok);
});

test("deck-service: views per device may not exceed the total views", () => {
  const r = parseNewDeckSurprise(input({ maxScans: 5, maxScansPerDevice: 6 }));
  assert.equal(r.ok, false);
  assert.ok(parseNewDeckSurprise(input({ maxScans: 5, maxScansPerDevice: 5 })).ok);
});

test("deck-service: a deck that fails the validator is refused and nothing is stored", async () => {
  const before = await rowCount();
  const good = deckOf();
  const withExtra = { ...good, extra: "<script>alert(1)</script>" };
  const badColor = JSON.parse(JSON.stringify(good)) as Deck;
  (badColor.slides[0].background as { kind: string; color?: string }).color = "red";
  const tooMany = { ...good, slides: Array.from({ length: LIMITS.slides + 1 }, () => good.slides[0]) };
  const cases: unknown[] = ["not json", "{}", "[]", "null", "", JSON.stringify(withExtra), JSON.stringify(badColor), JSON.stringify(tooMany), null, undefined, 5, {}, JSON.stringify({ v: 1, ratio: "4:3", slides: good.slides })];
  for (const deckJson of cases) {
    assert.equal((await createDeckSurprise(db, owner, input({ deckJson }))).ok, false, String(deckJson).slice(0, 40));
  }
  assert.equal(await rowCount(), before);
});

test("deck-service: a deck with nothing on any slide is refused", async () => {
  const r = await createDeckSurprise(db, owner, input({}, emptyDeck()));
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.error, MSG_EMPTY_DECK);
  assert.equal((await createDeckSurprise(db, owner, input({}, buildTemplate("blank")))).ok, false);
});

test("deck-service: a deck that points at files that do not exist is refused and writes nothing", async () => {
  const before = await rowCount();
  const deck = deckOf();
  deck.slides[0].elements.push({ id: "pic", type: "image", mediaId: "11111111-1111-4111-8111-111111111111", x: 0, y: 0, w: 0.2, h: 0.2, rotation: 0 });
  const r = await createDeckSurprise(db, owner, input({}, deck));
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.error, MSG_MEDIA_MISSING);
  deck.slides[0].elements[deck.slides[0].elements.length - 1] = { id: "vid", type: "video", mediaId: "22222222-2222-4222-8222-222222222222", x: 0, y: 0, w: 0.2, h: 0.2, rotation: 0 };
  assert.equal((await createDeckSurprise(db, owner, input({}, deck))).ok, false);
  assert.equal(await rowCount(), before);
  // Parsing alone accepts a deck that references files; whether they exist is decided when it is saved.
  assert.equal(parseNewDeckSurprise(input({}, deck)).ok, true);
});

test("deck-service: an oversized document is refused before it is parsed", async () => {
  const r = await createDeckSurprise(db, owner, input({ deckJson: " ".repeat(LIMITS.documentBytes * 2 + 10) }));
  assert.equal(r.ok, false);
});

test("deck-service: the owner comes from the argument; two owners get separate rows", async () => {
  const a = await createDeckSurprise(db, owner, input());
  const b = await createDeckSurprise(db, other, input());
  assert.ok(a.ok && b.ok);
  if (!a.ok || !b.ok) return;
  const [ra] = await db.select().from(surprises).where(eq(surprises.id, a.value.id));
  const [rb] = await db.select().from(surprises).where(eq(surprises.id, b.value.id));
  assert.equal(ra.ownerId, owner);
  assert.equal(rb.ownerId, other);
  assert.notEqual(a.value.shareToken, b.value.shareToken);
});

test("deck-service: a non-object input is refused", async () => {
  for (const x of [null, undefined, 5, "x", true]) assert.equal((await createDeckSurprise(db, owner, x)).ok, false, String(x));
});

test("deck-form: only the known fields are read and extra fields are ignored", () => {
  const f = new FormData();
  f.set("title", "T");
  f.set("maxScans", "10");
  f.set("maxScansPerDevice", "3");
  f.set("maxViewers", "4");
  f.set("allowDownload", "on");
  f.set("deck", "{}");
  f.set("ownerId", "someone-else");
  f.set("shareToken", "A".repeat(22));
  f.set("scansUsed", "0");
  f.set("revoked", "true");
  f.set("content", "evil");
  assert.deepEqual(deckSurpriseInputFromForm(f), {
    title: "T",
    maxScans: 10,
    maxScansPerDevice: 3,
    maxViewers: 4,
    allowDownload: true,
    deckJson: "{}",
  });
});

test("deck-form: missing or odd values become values the service refuses", async () => {
  const empty = deckSurpriseInputFromForm(new FormData()) as Record<string, unknown>;
  assert.equal(empty.title, null);
  assert.ok(Number.isNaN(empty.maxScans) && Number.isNaN(empty.maxViewers) && Number.isNaN(empty.maxScansPerDevice));
  assert.equal(empty.allowDownload, false);
  assert.equal(empty.deckJson, null);
  assert.equal((await createDeckSurprise(db, owner, empty)).ok, false);

  const f = new FormData();
  f.set("title", new File(["x"], "t.txt"));
  f.set("deck", new File(["{}"], "d.json"));
  f.set("maxScans", " ");
  f.set("allowDownload", "yes");
  const odd = deckSurpriseInputFromForm(f) as Record<string, unknown>;
  assert.ok(odd.title instanceof File);
  assert.ok(Number.isNaN(odd.maxScans));
  assert.equal(odd.allowDownload, false, "only the exact value on counts as checked");
  assert.equal((await createDeckSurprise(db, owner, odd)).ok, false);
});
