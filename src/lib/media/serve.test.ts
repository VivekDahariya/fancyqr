import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLocalStorage } from "../storage/local.ts";
import type { Storage } from "../storage/types.ts";
import { mediaHeaders, serveStoredFile } from "./serve.ts";

let dir: string;
let storage: Storage;
const DATA = Uint8Array.from({ length: 100 }, (_, i) => i);

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "fancyqr-serve-"));
  storage = createLocalStorage(dir);
  await storage.put("pic.jpg", DATA);
});
after(async () => rm(dir, { recursive: true, force: true }));

const bytesOf = async (r: Response) => new Uint8Array(await r.arrayBuffer());

test("serve: the whole file, with the recorded type and the safety headers", async () => {
  const r = await serveStoredFile(storage, "pic.jpg", "image/jpeg", null);
  assert.equal(r.status, 200);
  assert.deepEqual(await bytesOf(r), DATA);
  assert.equal(r.headers.get("content-type"), "image/jpeg");
  assert.equal(r.headers.get("content-length"), "100");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.equal(r.headers.get("content-security-policy"), "default-src 'none'; sandbox");
  assert.equal(r.headers.get("cross-origin-resource-policy"), "same-origin");
  assert.equal(r.headers.get("cache-control"), "private, no-store");
  assert.equal(r.headers.get("content-disposition"), "inline");
  assert.equal(r.headers.get("accept-ranges"), "bytes");
});

test("serve: a byte range gives 206 with exactly those bytes", async () => {
  const r = await serveStoredFile(storage, "pic.jpg", "image/jpeg", "bytes=10-19");
  assert.equal(r.status, 206);
  assert.deepEqual(await bytesOf(r), DATA.subarray(10, 20));
  assert.equal(r.headers.get("content-range"), "bytes 10-19/100");
  assert.equal(r.headers.get("content-length"), "10");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  const tail = await serveStoredFile(storage, "pic.jpg", "image/jpeg", "bytes=-5");
  assert.deepEqual(await bytesOf(tail), DATA.subarray(95));
  const open = await serveStoredFile(storage, "pic.jpg", "image/jpeg", "bytes=90-");
  assert.deepEqual(await bytesOf(open), DATA.subarray(90));
  assert.equal(open.headers.get("content-range"), "bytes 90-99/100");
});

test("serve: a range past the end is 416 and says how long the file is", async () => {
  const r = await serveStoredFile(storage, "pic.jpg", "image/jpeg", "bytes=500-");
  assert.equal(r.status, 416);
  assert.equal(r.headers.get("content-range"), "bytes */100");
});

test("serve: a missing file is a plain 404 that is never cached", async () => {
  const r = await serveStoredFile(storage, "nothing.jpg", "image/jpeg", null);
  assert.equal(r.status, 404);
  assert.equal(r.headers.get("cache-control"), "private, no-store");
  assert.equal(r.headers.get("content-type")?.startsWith("image/"), false);
});

test("serve: a stored mime can never turn the response into something that runs", () => {
  const h = mediaHeaders("image/png");
  assert.match(h["Content-Security-Policy"], /sandbox/);
  assert.match(h["Content-Security-Policy"], /default-src 'none'/);
});

test("serve: with a filename the browser is told to save the file, and everything else stays the same", async () => {
  const r = await serveStoredFile(storage, "pic.jpg", "image/jpeg", null, { filename: "fancyqr-picture-3fa85f64.jpg" });
  assert.equal(r.status, 200);
  assert.deepEqual(await bytesOf(r), DATA);
  assert.equal(r.headers.get("content-disposition"), 'attachment; filename="fancyqr-picture-3fa85f64.jpg"');
  assert.equal(r.headers.get("content-type"), "image/jpeg");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.equal(r.headers.get("content-security-policy"), "default-src 'none'; sandbox");
  assert.equal(r.headers.get("cache-control"), "private, no-store");
});

test("serve: a saved file can still be fetched in parts, and a missing one is still a 404", async () => {
  const part = await serveStoredFile(storage, "pic.jpg", "image/jpeg", "bytes=10-19", { filename: "a.jpg" });
  assert.equal(part.status, 206);
  assert.deepEqual(await bytesOf(part), DATA.slice(10, 20));
  assert.equal(part.headers.get("content-disposition"), 'attachment; filename="a.jpg"');
  const gone = await serveStoredFile(storage, "nothing.jpg", "image/jpeg", null, { filename: "a.jpg" });
  assert.equal(gone.status, 404);
  assert.equal(gone.headers.get("content-disposition"), null);
});

test("serve: without a filename the file is shown, not saved", () => {
  assert.equal(mediaHeaders("image/png")["Content-Disposition"], "inline");
  assert.equal(mediaHeaders("image/png", "x.png")["Content-Disposition"], 'attachment; filename="x.png"');
});
