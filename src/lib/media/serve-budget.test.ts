import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { Client } from "@libsql/client";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/libsql/migrator";
import { createDb, type Db } from "../../db/client.ts";
import { rateLimits } from "../../db/schema.ts";
import { hashToken } from "../auth/tokens.ts";
import { rateLimit } from "../ratelimit.ts";
import { MEDIA_LIMITS } from "./config.ts";
import { meterResponse, MIB, ownerBudget, OWNER_BUDGET_MIB, refuseOverBudget, STEP_MIB, viewerBudget, VIEWER_BUDGET_MIB, type MediaBudget } from "./serve-budget.ts";
import { TICKET_LIFETIME_SEC } from "./ticket.ts";

let db: Db;
let client: Client;
let dir: string;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "fancyqr-budget-"));
  const made = await createDb(`file:${join(dir, "test.db")}`);
  db = made.db;
  client = made.client;
  await migrate(db, { migrationsFolder: "./drizzle" });
});

after(() => {
  client.close();
  rmSync(dir, { recursive: true, force: true });
});

const CHUNK = new Uint8Array(MIB);
/** A file of this many bytes, read lazily in 1 MiB pieces. */
function file(bytes: number, init: ResponseInit = { status: 200, headers: { "Content-Type": "video/mp4", "X-Test": "kept" } }): Response {
  let left = bytes;
  return new Response(new ReadableStream<Uint8Array>({
    pull(c) {
      if (left <= 0) return c.close();
      const n = Math.min(left, MIB);
      left -= n;
      c.enqueue(n === MIB ? CHUNK : CHUNK.subarray(0, n));
    },
  }, { highWaterMark: 0 }), init);
}

/** What a viewer's browser would receive: bytes read, and whether the sending ended with an error. */
async function drain(res: Response, stopAfterBytes = Infinity): Promise<{ bytes: number; failed: boolean; cancelled: boolean }> {
  const reader = res.body!.getReader();
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return { bytes, failed: false, cancelled: false };
      bytes += value.byteLength;
      if (bytes >= stopAfterBytes) {
        await reader.cancel();
        return { bytes, failed: false, cancelled: true };
      }
    }
  } catch {
    return { bytes, failed: true, cancelled: false };
  }
}

const used = async (b: MediaBudget) => {
  const [row] = await db.select().from(rateLimits).where(eq(rateLimits.key, `${b.scope}:${hashToken(b.identifier)}`));
  return row?.count ?? 0;
};

/** What a route does: let in, then send counted. */
async function fetchFile(b: MediaBudget, bytes: number, now?: number): Promise<{ refused: Response | null; got?: Awaited<ReturnType<typeof drain>> }> {
  const refused = await refuseOverBudget(db, b, now);
  if (refused) return { refused };
  return { refused: null, got: await drain(meterResponse(db, b, file(bytes), now)) };
}

test("budget: the numbers leave room for real use and still stop a loop", () => {
  assert.ok(VIEWER_BUDGET_MIB * MIB >= 4 * MEDIA_LIMITS.accountBytes, "at least four full views of the biggest possible surprise");
  assert.ok(VIEWER_BUDGET_MIB * MIB <= 5 * MEDIA_LIMITS.accountBytes, "but not unlimited");
  assert.ok(OWNER_BUDGET_MIB * MIB >= 3 * MEDIA_LIMITS.accountBytes, "an owner can reload the editor several times");
  assert.deepEqual(viewerBudget("tok"), { scope: "media-viewer", identifier: "tok", limit: VIEWER_BUDGET_MIB, windowSec: TICKET_LIFETIME_SEC });
  assert.deepEqual(ownerBudget("u1"), { scope: "media-owner", identifier: "u1", limit: OWNER_BUDGET_MIB, windowSec: 600 });
});

test("budget: a whole file costs its size in MiB, rounded up; a small one costs 1", async () => {
  const b = viewerBudget("whole");
  assert.deepEqual((await fetchFile(b, 22_666_467)).got, { bytes: 22_666_467, failed: false, cancelled: false });
  assert.equal(await used(b), 22, "21.6 MiB is 22");
  const s = viewerBudget("small");
  await fetchFile(s, 100_000);
  assert.equal(await used(s), 1);
  const e = viewerBudget("exact");
  await fetchFile(e, 5 * MIB);
  assert.equal(await used(e), 5, "exactly 5 MiB is 5");
  const o = viewerBudget("over");
  await fetchFile(o, 5 * MIB + 1);
  assert.equal(await used(o), 6, "one byte over is the next MiB");
});

test("budget: only what was really sent is counted, so skipping ahead in a video does not use up the allowance", async () => {
  const b = viewerBudget("skipper");
  // a browser asks for the rest of a 50 MiB video, reads 10 MiB and stops, three times over
  for (let i = 0; i < 3; i++) {
    assert.equal(await refuseOverBudget(db, b), null);
    const got = await drain(meterResponse(db, b, file(50 * MIB)), 10 * MIB);
    assert.deepEqual(got, { bytes: 10 * MIB, failed: false, cancelled: true });
  }
  assert.equal(await used(b), 30, "30 MiB were sent, not 150");
});

test("budget: one ticket can be sent a 22 MiB video 27 times; the 28th is cut off part-way; the 29th is refused with a wait time", async () => {
  const b = viewerBudget("looper");
  const size = 22 * MIB;
  for (let i = 1; i <= 27; i++) assert.deepEqual((await fetchFile(b, size, 10_000)).got, { bytes: size, failed: false, cancelled: false }, `fetch ${i}`);
  assert.equal(await used(b), 594);
  const cut = await fetchFile(b, size, 10_040);
  assert.equal(cut.refused, null, "still let in: 594 of 600 used");
  assert.equal(cut.got!.failed, true, "the sending stops with an error when the allowance runs out");
  assert.ok(cut.got!.bytes < size && cut.got!.bytes <= (600 - 594 + 2 * STEP_MIB) * MIB, `only ${cut.got!.bytes / MIB} MiB were sent`);
  const r = (await fetchFile(b, size, 10_050)).refused!;
  assert.equal(r.status, 429);
  assert.equal(r.headers.get("Retry-After"), String(TICKET_LIFETIME_SEC - 50));
  assert.equal(r.headers.get("Cache-Control"), "private, no-store");
  assert.match(await r.text(), /try again later/i);
});

test("budget: 30 requests at the same moment cannot send much more than the allowance", async () => {
  const b = viewerBudget("crowd");
  const all = await Promise.all(Array.from({ length: 30 }, async () => (await fetchFile(b, 50 * MIB, 20_000)).got));
  const total = all.reduce((sum, g) => sum + (g?.bytes ?? 0), 0) / MIB;
  assert.ok(total >= VIEWER_BUDGET_MIB - 1, `the allowance was really used (${total} MiB)`);
  assert.ok(total <= VIEWER_BUDGET_MIB + 30 * (STEP_MIB + 1), `${total} MiB sent, against 1500 MiB asked for`);
  assert.ok(all.filter((g) => g && g.failed).length >= 20, "most were cut off");
  assert.equal((await fetchFile(b, 1, 20_001)).refused?.status, 429);
});

test("budget: another ticket has its own allowance, and the owner scope is separate even for the same text", async () => {
  const a = viewerBudget("t-one");
  await rateLimit(db, { ...a, cost: 600, nowSec: 30_000 });
  assert.equal((await fetchFile(a, MIB, 30_000)).refused?.status, 429);
  assert.equal((await fetchFile(viewerBudget("t-two"), MIB, 30_000)).refused, null);
  assert.equal((await fetchFile(ownerBudget("t-one"), MIB, 30_000)).refused, null);
});

test("budget: the allowance starts again when the ticket's own time is over", async () => {
  const b = viewerBudget("renews");
  await rateLimit(db, { ...b, cost: 600, nowSec: 40_000 });
  assert.equal((await fetchFile(b, MIB, 40_001)).refused?.status, 429);
  assert.equal((await fetchFile(b, MIB, 40_000 + TICKET_LIFETIME_SEC)).refused, null);
});

test("budget: the owner's allowance is larger and renews every ten minutes", async () => {
  const b = ownerBudget("owner-1");
  for (let i = 0; i < 20; i++) assert.deepEqual((await fetchFile(b, 50 * MIB, 50_000)).got?.failed, false, `fetch ${i + 1}`);
  assert.equal(await used(b), 1000);
  assert.equal((await fetchFile(b, 50 * MIB, 50_000)).refused?.status, 429, "the 21st is not let in");
  assert.equal((await fetchFile(b, 50 * MIB, 50_600)).refused, null);
});

test("budget: answers without a body, and the status and headers of those with one, are passed on untouched", async () => {
  const b = viewerBudget("passthrough");
  const notFound = new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store" } });
  const noBody = new Response(null, { status: 416, headers: { "Content-Range": "bytes */5" } });
  assert.equal(meterResponse(db, b, noBody), noBody);
  assert.equal(await refuseOverBudget(db, b), null);
  const metered = meterResponse(db, b, file(3 * MIB, { status: 206, headers: { "Content-Range": "bytes 0-3145727/9999999", "Content-Length": String(3 * MIB), "X-Test": "kept" } }));
  assert.equal(metered.status, 206);
  assert.equal(metered.headers.get("Content-Range"), "bytes 0-3145727/9999999");
  assert.equal(metered.headers.get("Content-Length"), String(3 * MIB));
  assert.equal(metered.headers.get("X-Test"), "kept");
  assert.equal((await drain(metered)).bytes, 3 * MIB);
  assert.equal(await used(b), 3);
  assert.equal(await notFound.text(), "Not found");
});

test("budget: a database that cannot be reached while sending does not break a send that was already let in", async () => {
  const broken = { ...db, $client: { batch: async () => { throw new Error("down"); } } } as unknown as Db;
  const got = await drain(meterResponse(broken, viewerBudget("db-down"), file(20 * MIB)));
  assert.deepEqual(got, { bytes: 20 * MIB, failed: false, cancelled: false });
});

test("budget: when the allowance runs out mid-send, the read from storage is stopped too, and so is it when the viewer leaves", async () => {
  const b = viewerBudget("closes-source");
  await rateLimit(db, { ...b, cost: 596, nowSec: 60_000 });
  let sourceClosed = 0;
  const source = (n: number) => {
    let left = n;
    return new Response(new ReadableStream<Uint8Array>({
      pull(c) { if (left <= 0) return c.close(); left -= MIB; c.enqueue(CHUNK); },
      cancel() { sourceClosed++; },
    }, { highWaterMark: 0 }), { status: 200 });
  };
  const cutOff = await drain(meterResponse(db, b, source(50 * MIB), 60_000));
  assert.equal(cutOff.failed, true);
  assert.equal(sourceClosed, 1, "cut off: the source is cancelled");
  const left = await drain(meterResponse(db, viewerBudget("closes-source-2"), source(50 * MIB), 60_000), 2 * MIB);
  assert.equal(left.cancelled, true);
  assert.equal(sourceClosed, 2, "viewer left: the source is cancelled");
});
