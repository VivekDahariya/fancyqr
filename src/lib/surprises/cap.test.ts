import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { count, eq } from "drizzle-orm";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { media, surprises, users } from "../../db/schema.ts";
import { newId } from "../auth/tokens.ts";
import { buildTemplate } from "../deck/templates.ts";
import { setBackground } from "../deck/style.ts";
import { registerMedia } from "../media/service.ts";
import { MAX_SURPRISES_PER_USER, MSG_TOO_MANY_SURPRISES, countOwnedSurprises, hasRoomForSurprise } from "./cap.ts";
import { createDeckSurprise } from "./deck-service.ts";
import { createSurprise, deleteOwnedSurprise } from "./service.ts";

let db: Db;
let cleanup: () => Promise<void>;
before(async () => {
  ({ db, cleanup } = await createTestDb());
});
after(async () => cleanup());

async function newUser(): Promise<string> {
  const id = newId();
  await db.insert(users).values({ id, email: `${id}@example.com`, passwordHash: "x" });
  return id;
}
const deckInput = (title = "S", deck: unknown = buildTemplate("title-message")!) => ({ title, maxScans: 5, maxScansPerDevice: 2, maxViewers: 3, allowDownload: false, deckJson: JSON.stringify(deck) });
const oldInput = (title = "Old") => ({ title, textBody: "hello", maxScans: 5, maxScansPerDevice: 2, maxViewers: 3, allowDownload: false });
async function rows(ownerId: string): Promise<number> {
  const [r] = await db.select({ n: count() }).from(surprises).where(eq(surprises.ownerId, ownerId));
  return r.n;
}
async function fill(ownerId: string, n: number) {
  for (let i = 0; i < n; i++) assert.ok((await createDeckSurprise(db, ownerId, deckInput(`s${i}`))).ok, `surprise ${i + 1}`);
}

test("cap: the limit is 25", () => {
  assert.equal(MAX_SURPRISES_PER_USER, 25);
  assert.match(MSG_TOO_MANY_SURPRISES, /25/);
});

test("cap: an account can have exactly the limit, and the next one is refused with nothing stored", async () => {
  const u = await newUser();
  await fill(u, MAX_SURPRISES_PER_USER);
  assert.equal(await countOwnedSurprises(db, u), MAX_SURPRISES_PER_USER);
  assert.equal(await hasRoomForSurprise(db, u), false);
  const r = await createDeckSurprise(db, u, deckInput("one too many"));
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.error, MSG_TOO_MANY_SURPRISES);
  assert.equal(await rows(u), MAX_SURPRISES_PER_USER);
});

test("cap: the old form is held to the same limit", async () => {
  const u = await newUser();
  await fill(u, MAX_SURPRISES_PER_USER - 1);
  assert.ok((await createSurprise(db, u, oldInput())).ok, "the last one fits");
  const r = await createSurprise(db, u, oldInput("too many"));
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.error, MSG_TOO_MANY_SURPRISES);
  assert.equal(await rows(u), MAX_SURPRISES_PER_USER);
});

test("cap: it is per account - someone at the limit does not stop anyone else", async () => {
  const full = await newUser();
  const other = await newUser();
  await fill(full, MAX_SURPRISES_PER_USER);
  assert.ok((await createDeckSurprise(db, other, deckInput("fine"))).ok);
  assert.equal(await rows(other), 1);
});

test("cap: deleting one makes room again", async () => {
  const u = await newUser();
  await fill(u, MAX_SURPRISES_PER_USER);
  const [first] = await db.select({ id: surprises.id }).from(surprises).where(eq(surprises.ownerId, u)).limit(1);
  assert.ok(await deleteOwnedSurprise(db, u, first.id));
  assert.equal(await hasRoomForSurprise(db, u), true);
  assert.ok((await createDeckSurprise(db, u, deckInput("again"))).ok);
  assert.equal((await createDeckSurprise(db, u, deckInput("and again"))).ok, false);
});

test("cap: a revoked surprise still counts until it is deleted", async () => {
  const u = await newUser();
  await fill(u, MAX_SURPRISES_PER_USER);
  await db.update(surprises).set({ revoked: true }).where(eq(surprises.ownerId, u));
  assert.equal((await createDeckSurprise(db, u, deckInput("no"))).ok, false);
});

test("cap: simultaneous creations cannot get past it - exactly the free places are filled", async () => {
  const u = await newUser();
  await fill(u, MAX_SURPRISES_PER_USER - 3);
  const results = await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 2 === 0 ? createDeckSurprise(db, u, deckInput(`race${i}`)) : createSurprise(db, u, oldInput(`race${i}`)))));
  assert.equal(results.filter((r) => r.ok).length, 3);
  assert.equal(await rows(u), MAX_SURPRISES_PER_USER);
});

test("cap: a refused surprise claims none of its files and says it is the limit, not a missing file", async () => {
  const u = await newUser();
  await fill(u, MAX_SURPRISES_PER_USER);
  const fid = newId();
  assert.ok((await registerMedia(db, u, { id: fid, mime: "image/png", bytes: 1000, storageKey: `k-${fid}` })).ok);
  const deck = setBackground(buildTemplate("title-message")!, 0, { kind: "image", mediaId: fid })!;
  const r = await createDeckSurprise(db, u, deckInput("with picture", deck));
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.error, MSG_TOO_MANY_SURPRISES);
  const [m] = await db.select().from(media).where(eq(media.id, fid));
  assert.equal(m.surpriseId, null, "the picture is still unclaimed");
  assert.equal(await rows(u), MAX_SURPRISES_PER_USER);
});

test("cap: a file that is not usable is still reported as such when there is room", async () => {
  const u = await newUser();
  const deck = setBackground(buildTemplate("title-message")!, 0, { kind: "image", mediaId: newId() })!;
  const r = await createDeckSurprise(db, u, deckInput("x", deck));
  assert.equal(r.ok, false);
  if (!r.ok) assert.notEqual(r.error, MSG_TOO_MANY_SURPRISES);
});

test("cap: every way of creating a surprise has the check inside its insert (source guard)", async () => {
  const deckService = await readFile("src/lib/surprises/deck-service.ts", "utf8");
  const service = await readFile("src/lib/surprises/service.ts", "utf8");
  assert.equal((deckService.match(/\$\{CAP_SQL\}/g) ?? []).length, 2, "with files and without");
  assert.equal((service.match(/\$\{CAP_SQL\}/g) ?? []).length, 1);
  assert.doesNotMatch(deckService, /db\.insert\(surprises\)/);
  assert.doesNotMatch(service, /db\.insert\(surprises\)/);
});

test("cap and confirmation: the pages say so before work is lost, and delete and revoke always ask first (source guard)", async () => {
  const dash = await readFile("src/app/dashboard/page.tsx", "utf8");
  assert.doesNotMatch(dash, /<form action=\{(?:delete|revoke)SurpriseAction\}/, "no one-click delete or revoke form");
  assert.equal((dash.match(/<ConfirmAction/g) ?? []).length, 2);
  assert.match(dash, /<ConfirmAction\s+action=\{revokeSurpriseAction\}/, "revoke goes through the question");
  assert.match(dash, /<ConfirmAction\s+action=\{deleteSurpriseAction\}/, "delete goes through the question");
  assert.match(dash, /cannot be undone/);
  for (const page of ["src/app/dashboard/new/page.tsx", "src/app/dashboard/new/deck/page.tsx"]) {
    assert.match(await readFile(page, "utf8"), /hasRoomForSurprise\(/, page);
  }
  const confirm = await readFile("src/app/ui/confirm-action.tsx", "utf8");
  assert.match(confirm, /type="button" onClick=\{\(\) => setAsking\(true\)\}/, "the first button only asks");
  assert.match(confirm, /e\.key === "Escape"/);
  assert.equal((confirm.match(/type="submit"/g) ?? []).length, 1, "one submit button, and only in the question");
});
