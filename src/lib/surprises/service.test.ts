import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { surprises, users, viewers } from "../../db/schema.ts";
import { hashToken, newId } from "../auth/tokens.ts";
import {
  createSurprise,
  deleteOwnedSurprise,
  getOwnedSurprise,
  listOwnedSurprises,
  revokeOwnedSurprise,
  viewSurprise,
} from "./service.ts";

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

async function make(ownerId: string, overrides: Record<string, unknown> = {}) {
  const r = await createSurprise(db, ownerId, {
    title: "Birthday",
    textBody: "Happy birthday!",
    maxScans: 5,
    maxViewers: 3,
    ...overrides,
  });
  assert.equal(r.ok, true);
  if (!r.ok) throw new Error("setup failed");
  return r.value;
}

test("surprises: createSurprise stores a row owned by the caller with a share token", async () => {
  const owner = await makeUser("create@example.com");
  const { id, shareToken } = await make(owner);
  assert.match(shareToken, /^[A-Za-z0-9_-]{22}$/);
  const rows = await db.select().from(surprises).where(eq(surprises.id, id));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ownerId, owner);
  assert.equal(rows[0].scansUsed, 0);
  assert.equal(rows[0].revoked, false);
});

test("surprises: createSurprise with invalid input fails and stores nothing", async () => {
  const owner = await makeUser("invalid@example.com");
  const before = (await db.select().from(surprises)).length;
  const r = await createSurprise(db, owner, { title: "", textBody: "x", maxScans: 5, maxViewers: 1 });
  assert.equal(r.ok, false);
  assert.equal((await db.select().from(surprises)).length, before);
});

test("surprises: listOwnedSurprises returns only the caller's rows, with viewersUsed", async () => {
  const a = await makeUser("list-a@example.com");
  const b = await makeUser("list-b@example.com");
  const sa = await make(a, { title: "A's" });
  await make(b, { title: "B's" });
  await viewSurprise(db, sa.shareToken, "device-1");
  const list = await listOwnedSurprises(db, a);
  assert.equal(list.length, 1);
  assert.equal(list[0].title, "A's");
  assert.equal(list[0].viewersUsed, 1);
  assert.equal(list[0].scansUsed, 1);
});

test("surprises: getOwnedSurprise returns null for another user's id, unknown ids and junk", async () => {
  const a = await makeUser("get-a@example.com");
  const b = await makeUser("get-b@example.com");
  const sa = await make(a);
  assert.equal((await getOwnedSurprise(db, a, sa.id))?.id, sa.id);
  assert.equal(await getOwnedSurprise(db, b, sa.id), null); // the "change the id in the URL" attack
  assert.equal(await getOwnedSurprise(db, a, newId()), null);
  assert.equal(await getOwnedSurprise(db, a, "' OR 1=1 --"), null);
});

test("surprises: only the owner can revoke; a revoked surprise cannot be viewed", async () => {
  const a = await makeUser("rev-a@example.com");
  const b = await makeUser("rev-b@example.com");
  const s = await make(a);
  assert.equal(await revokeOwnedSurprise(db, b, s.id), false);
  assert.equal((await viewSurprise(db, s.shareToken, "d1")).status, "ok");
  assert.equal(await revokeOwnedSurprise(db, a, s.id), true);
  assert.equal((await getOwnedSurprise(db, a, s.id))?.revoked, true);
  assert.deepEqual(await viewSurprise(db, s.shareToken, "d1"), { status: "not_found" });
});

test("surprises: only the owner can delete; deleting removes viewers and the link", async () => {
  const a = await makeUser("del-a@example.com");
  const b = await makeUser("del-b@example.com");
  const s = await make(a);
  await viewSurprise(db, s.shareToken, "d1");
  assert.equal(await deleteOwnedSurprise(db, b, s.id), false);
  assert.equal(await deleteOwnedSurprise(db, a, s.id), true);
  assert.equal((await db.select().from(viewers).where(eq(viewers.surpriseId, s.id))).length, 0);
  assert.deepEqual(await viewSurprise(db, s.shareToken, "d1"), { status: "not_found" });
});

test("surprises: a view returns exactly the public fields, no ids, token or owner", async () => {
  const owner = await makeUser("dto@example.com");
  const s = await make(owner, { maxScans: 5 });
  const r = await viewSurprise(db, s.shareToken, "d1");
  assert.equal(r.status, "ok");
  if (r.status !== "ok") return;
  assert.deepEqual(Object.keys(r.surprise).sort(), [
    "allowDownload",
    "mediaKind",
    "textBody",
    "title",
  ]);
  // the viewer is not told how many views remain; the owner-side count still moved
  assert.equal((await getOwnedSurprise(db, owner, s.id))?.scansUsed, 1);
  assert.equal(r.surprise.textBody, "Happy birthday!");
});

test("surprises: every view counts toward max_scans, including the same device reopening", async () => {
  const owner = await makeUser("scans@example.com");
  const s = await make(owner, { maxScans: 3, maxViewers: 5 });
  for (const expectedUsed of [1, 2, 3]) {
    const r = await viewSurprise(db, s.shareToken, "A");
    assert.equal(r.status, "ok");
    assert.equal((await getOwnedSurprise(db, owner, s.id))?.scansUsed, expectedUsed);
  }
  assert.deepEqual(await viewSurprise(db, s.shareToken, "A"), { status: "limit_reached" });
  assert.deepEqual(await viewSurprise(db, s.shareToken, "B"), { status: "limit_reached" });
  assert.equal((await getOwnedSurprise(db, owner, s.id))?.scansUsed, 3);
});

test("surprises: a new device beyond max_viewers is rejected without using a scan; existing devices continue", async () => {
  const owner = await makeUser("viewers@example.com");
  const s = await make(owner, { maxScans: 10, maxViewers: 2 });
  assert.equal((await viewSurprise(db, s.shareToken, "A")).status, "ok");
  assert.equal((await viewSurprise(db, s.shareToken, "B")).status, "ok");
  assert.deepEqual(await viewSurprise(db, s.shareToken, "C"), { status: "viewers_full" });
  const afterReject = await getOwnedSurprise(db, owner, s.id);
  assert.equal(afterReject?.scansUsed, 2); // the rejected view consumed nothing
  assert.equal(afterReject?.viewersUsed, 2);
  assert.equal((await viewSurprise(db, s.shareToken, "A")).status, "ok"); // existing device reopens
  assert.equal((await getOwnedSurprise(db, owner, s.id))?.scansUsed, 3);
});

test("surprises: malformed or unknown tokens and bad viewer keys give not_found", async () => {
  const owner = await makeUser("bad@example.com");
  const s = await make(owner);
  const nf = { status: "not_found" };
  assert.deepEqual(await viewSurprise(db, "A".repeat(22), "d1"), nf);
  for (const t of ["", "short", "../../etc", "' OR 1=1 --", undefined, null, 5]) {
    assert.deepEqual(await viewSurprise(db, t, "d1"), nf, JSON.stringify(t));
  }
  for (const k of ["", undefined, null, 5, "k".repeat(201)]) {
    assert.deepEqual(await viewSurprise(db, s.shareToken, k), nf, JSON.stringify(k));
  }
  assert.equal((await getOwnedSurprise(db, owner, s.id))?.scansUsed, 0);
});

test("surprises: race - two devices fight for the last scan, exactly one wins", async () => {
  const owner = await makeUser("race1@example.com");
  const s = await make(owner, { maxScans: 1, maxViewers: 5 });
  const results = await Promise.all([
    viewSurprise(db, s.shareToken, "A"),
    viewSurprise(db, s.shareToken, "B"),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), ["limit_reached", "ok"]);
  assert.equal((await getOwnedSurprise(db, owner, s.id))?.scansUsed, 1);
});

test("surprises: race - two new devices fight for the last viewer slot, exactly one wins", async () => {
  const owner = await makeUser("race2@example.com");
  const s = await make(owner, { maxScans: 10, maxViewers: 1 });
  const results = await Promise.all([
    viewSurprise(db, s.shareToken, "A"),
    viewSurprise(db, s.shareToken, "B"),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), ["ok", "viewers_full"]);
  const row = await getOwnedSurprise(db, owner, s.id);
  assert.equal(row?.viewersUsed, 1);
  assert.equal(row?.scansUsed, 1); // the loser's scan was rolled back
});

test("surprises: stress - 20 simultaneous devices against a 5-scan limit give exactly 5 successes", async () => {
  const owner = await makeUser("stress@example.com");
  const s = await make(owner, { maxScans: 5, maxViewers: 100 });
  const results = await Promise.all(
    Array.from({ length: 20 }, (_, i) => viewSurprise(db, s.shareToken, `device-${i}`)),
  );
  assert.equal(results.filter((r) => r.status === "ok").length, 5);
  assert.equal(results.filter((r) => r.status === "limit_reached").length, 15);
  const row = await getOwnedSurprise(db, owner, s.id);
  assert.equal(row?.scansUsed, 5);
  assert.equal(row?.viewersUsed, 5);
});

test("surprises: per-device scan counters track each device and ignore rejected views", async () => {
  const owner = await makeUser("counters@example.com");
  const s = await make(owner, { maxScans: 3, maxViewers: 5 });
  await viewSurprise(db, s.shareToken, "A");
  await viewSurprise(db, s.shareToken, "A");
  await viewSurprise(db, s.shareToken, "B");
  assert.deepEqual(await viewSurprise(db, s.shareToken, "A"), { status: "limit_reached" });
  const rows = await db.select().from(viewers).where(eq(viewers.surpriseId, s.id));
  const byHash = new Map(rows.map((r) => [r.viewerHash, r.scans]));
  assert.equal(byHash.get(hashToken("A")), 2);
  assert.equal(byHash.get(hashToken("B")), 1);
  assert.equal(rows.length, 2);
});

test("surprises: a device stops at its per-device cap while other devices continue", async () => {
  const owner = await makeUser("devcap@example.com");
  const s = await make(owner, { maxScans: 6, maxViewers: 3, maxScansPerDevice: 2 });
  assert.equal((await viewSurprise(db, s.shareToken, "A")).status, "ok");
  assert.equal((await viewSurprise(db, s.shareToken, "A")).status, "ok");
  assert.deepEqual(await viewSurprise(db, s.shareToken, "A"), { status: "device_limit_reached" });
  assert.equal((await viewSurprise(db, s.shareToken, "B")).status, "ok");
  const row = (await db.select().from(surprises).where(eq(surprises.id, s.id)))[0];
  assert.equal(row.scansUsed, 3); // the refused attempt used nothing
  const rows = await db.select().from(viewers).where(eq(viewers.surpriseId, s.id));
  const per = new Map(rows.map((r) => [r.viewerHash, r.scans]));
  assert.equal(per.get(hashToken("A")), 2);
  assert.equal(per.get(hashToken("B")), 1);
});

test("surprises: a full device list and a device at its cap give different results", async () => {
  const owner = await makeUser("devcap2@example.com");
  const s = await make(owner, { maxScans: 10, maxViewers: 1, maxScansPerDevice: 2 });
  await viewSurprise(db, s.shareToken, "A");
  await viewSurprise(db, s.shareToken, "A");
  assert.deepEqual(await viewSurprise(db, s.shareToken, "A"), { status: "device_limit_reached" });
  assert.deepEqual(await viewSurprise(db, s.shareToken, "B"), { status: "viewers_full" });
});

test("surprises: a used-up total is reported even when the device is also at its cap", async () => {
  const owner = await makeUser("devcap3@example.com");
  const s = await make(owner, { maxScans: 2, maxViewers: 2, maxScansPerDevice: 2 });
  await viewSurprise(db, s.shareToken, "A");
  await viewSurprise(db, s.shareToken, "A");
  assert.deepEqual(await viewSurprise(db, s.shareToken, "A"), { status: "limit_reached" });
});

test("surprises: createSurprise rejects a per-device cap below 1 or above the total", async () => {
  const owner = await makeUser("devcap4@example.com");
  const before = (await db.select().from(surprises)).length;
  for (const maxScansPerDevice of [0, 6]) {
    const r = await createSurprise(db, owner, {
      title: "T",
      textBody: "x",
      maxScans: 5,
      maxViewers: 1,
      maxScansPerDevice,
    });
    assert.equal(r.ok, false, String(maxScansPerDevice));
  }
  assert.equal((await db.select().from(surprises)).length, before);
  const ok = await createSurprise(db, owner, {
    title: "T",
    textBody: "x",
    maxScans: 5,
    maxViewers: 1,
    maxScansPerDevice: 5,
  });
  assert.equal(ok.ok, true);
});

test("surprises: stress - 20 simultaneous opens from one device respect its cap", async () => {
  const owner = await makeUser("devcap5@example.com");
  const s = await make(owner, { maxScans: 10, maxViewers: 3, maxScansPerDevice: 3 });
  const results = await Promise.all(
    Array.from({ length: 20 }, () => viewSurprise(db, s.shareToken, "same")),
  );
  assert.equal(results.filter((r) => r.status === "ok").length, 3);
  assert.ok(results.every((r) => r.status === "ok" || r.status === "device_limit_reached"));
});

test("surprises: stress - 30 simultaneous opens across 10 devices keep both caps", async () => {
  const owner = await makeUser("devcap6@example.com");
  const s = await make(owner, { maxScans: 15, maxViewers: 10, maxScansPerDevice: 2 });
  const results = await Promise.all(
    Array.from({ length: 30 }, (_, i) => viewSurprise(db, s.shareToken, `dev-${i % 10}`)),
  );
  assert.equal(results.filter((r) => r.status === "ok").length, 15);
  const row = (await db.select().from(surprises).where(eq(surprises.id, s.id)))[0];
  assert.equal(row.scansUsed, 15);
  const rows = await db.select().from(viewers).where(eq(viewers.surpriseId, s.id));
  assert.ok(rows.length <= 10);
  assert.ok(rows.every((r) => r.scans <= 2));
  assert.equal(rows.reduce((n, r) => n + r.scans, 0), 15);
});
